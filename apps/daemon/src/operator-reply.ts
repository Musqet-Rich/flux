import type { EventPayloads, KnownEvent } from '@flux/protocol';

import { entryText } from './routing/entry-text.ts';
import { trailingQuestion } from './routing/trailing-question.ts';

// ADR 0049: a turn that answered the operator's own message needs no flux_notify; its reply is
// its status. A turn the operator's write started or joined, and did not interrupt (`answering`,
// read live at its `turn.ended`, since a write that joined a running turn is not in its logged
// `turn.started`), that ends with a reply, leaves a push for the idle after it:
// - when the reply ends on a question (§ 19's trailing question), that question, raised once,
//   here; after a `done` or another pushed report, with that report's summary beside it, so the
//   lock screen (one notice per session) keeps both;
// - otherwise, when the turn pushed no report of its own (no `done` or `blocked`, no notify or
//   turn end that qualified), the start of the reply.
// A `blocked` is the turn's question already, so it leaves nothing. A turn whose end the phone
// rule muted (a routed child's, § 22) leaves nothing either. An ask in the turn was answered in
// it, so the text after it is the reply, and a question there is a new one. The push waits out the
// daemon's own `{self}` turns that run before the idle (a nudge sequence, an auto-compaction,
// § 20), as a folded context push does. The text is for the operator only, so it is clipped but
// not escaped. Pure bookkeeping: the notifier (create-notifier.ts) decides whether it qualifies
// and sends it.

export interface ReplyPush {
  // The reply ends on a question the turn did not otherwise structure (trailing-question.ts).
  question: boolean;
  summary: string;
}

// How the notifier judged an event: it qualified for a push, or the phone rule muted it.
export interface Judged {
  alerted: boolean;
  muted: boolean;
}

export interface OperatorReply {
  observe: (event: KnownEvent, judged: Judged) => void;
  // The push the session's last operator turn left for its idle, taken once; null for none.
  take: (session: string) => ReplyPush | null;
}

interface Turn {
  notifies: EventPayloads['notify'][];
  // The assistant text after the last notify, and the turn's final reply.
  after: string[];
  reply: string;
  // The summary of the turn's last `done` or pushed report ('' for a pushed turn end), or null.
  told: string | null;
  blocked: boolean;
}

const max = 200;

const fresh = (): Turn => ({
  notifies: [],
  after: [],
  reply: '',
  told: null,
  blocked: false,
});

const pushOf = (t: Turn): ReplyPush | null => {
  if (t.blocked || t.reply.trim() === '') return null;
  const question = trailingQuestion({
    text: t.after.join('\n'),
    // An ask in the turn was answered in it and cleared the text before it (`asked`), so a
    // question here was written after it: a new one, raised here.
    askAfterLastNotify: false,
    notifies: t.notifies,
  });
  if (question !== null) {
    const beside = t.told === null || t.told === '' ? question : `${question} | ${t.told}`;
    return { question: true, summary: entryText.plain(beside, max) };
  }
  return t.told === null ? { question: false, summary: entryText.plain(t.reply, max) } : null;
};

// The daemon's own turn (a nudge step, a compaction): the operator's reply waits it out.
const selfOnly = (provenance: readonly string[] | undefined): boolean =>
  provenance !== undefined &&
  provenance.length > 0 &&
  provenance.every((source) => source === 'self');

const notified = (t: Turn, n: EventPayloads['notify'], alerted: boolean): void => {
  t.notifies.push(n);
  t.after = [];
  if (n.level === 'blocked') t.blocked = true;
  else if (alerted || n.level === 'done') t.told = n.summary;
};

// An ask the turn raised is answered before it goes on, so the text before it, its question
// included, is no longer the reply: only what is written after it counts.
const asked = (t: Turn): void => {
  t.after = [];
  t.reply = '';
};

// `answering`: the session's running turn is the operator's and was not interrupted.
export const operatorReply = (answering: (session: string) => boolean): OperatorReply => {
  const turns = new Map<string, Turn>();
  const left = new Map<string, ReplyPush>();
  const turnOf = (session: string): Turn => {
    const found = turns.get(session);
    if (found !== undefined) return found;
    const t = fresh();
    turns.set(session, t);
    return t;
  };
  const ended = (session: string, judged: Judged): void => {
    const t = turns.get(session);
    turns.delete(session);
    if (t === undefined || judged.muted || !answering(session)) return;
    if (judged.alerted) t.told ??= '';
    const push = pushOf(t);
    if (push === null) left.delete(session);
    else left.set(session, push);
  };
  return {
    observe: (event, judged) => {
      const { session } = event;
      // A subagent's lines are not the turn's reply.
      if (event.parent !== undefined) return;
      if (event.type === 'turn.started') {
        if (!selfOnly(event.payload.provenance)) left.delete(session);
        turns.set(session, fresh());
      } else if (event.type === 'msg.assistant') {
        const t = turnOf(session);
        t.after.push(event.payload.text);
        t.reply = event.payload.text;
      } else if (event.type === 'notify') notified(turnOf(session), event.payload, judged.alerted);
      else if (event.type === 'ask') asked(turnOf(session));
      // A flux_push that rang or is held (ADR 0063 § 3) is the turn's pushed report: its reply
      // leaves no second push, unless it ends on a question.
      else if (event.type === 'push' && event.payload.notPushed !== true) {
        turnOf(session).told ??= '';
      } else if (event.type === 'turn.ended') ended(session, judged);
      else if (event.type === 'session.state' && event.payload.state === 'ended') {
        turns.delete(session);
        left.delete(session);
      }
    },
    take: (session) => {
      const push = left.get(session) ?? null;
      left.delete(session);
      return push;
    },
  };
};
