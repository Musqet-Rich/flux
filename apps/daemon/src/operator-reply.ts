import type { EventPayloads, KnownEvent } from '@flux/protocol';

import { trailingQuestion } from './routing/trailing-question.ts';

// ADR 0049: a turn that answered the operator's own message needs no flux_notify; its reply is
// its status. A turn whose sources include `operator`, read live at its `turn.ended` (the write
// that joined a running turn is not in its logged `turn.started`), that ends with a reply and
// pushed no report of its own (a `done` or `blocked`, or any notify or turn end the notifier
// pushed), leaves a push for the idle after it: the reply's question line when it ends on one
// (§ 19's trailing question, so it is raised once, here), else the start of the reply. An ask
// pushed in the turn was answered in it, so the reply still goes. Pure bookkeeping: the notifier
// (create-notifier.ts) decides whether the push qualifies and sends it.

export interface ReplyPush {
  // The reply ends on a question the turn did not otherwise structure (trailing-question.ts).
  question: boolean;
  summary: string;
}

export interface OperatorReply {
  // Every event, after the notifier judged it; `alerted`: it qualified for a push.
  observe: (event: KnownEvent, alerted: boolean) => void;
  // The push the session's last turn left for its idle, taken once; null for none.
  take: (session: string) => ReplyPush | null;
}

interface Turn {
  notifies: EventPayloads['notify'][];
  // The assistant text after the last notify, and the turn's final reply.
  after: string[];
  reply: string;
  askAfterLastNotify: boolean;
  // The turn reported to the phone itself, so its reply adds nothing.
  told: boolean;
}

const max = 200;

// Flattened to one line and cut at `max` characters, ending on `…`, never inside a surrogate pair.
const clip = (text: string): string => {
  const flat = text.replaceAll(/\s+/gu, ' ').trim();
  if (flat.length <= max) return flat;
  // A pair's first half reads as one code point above the basic plane.
  const end = (flat.codePointAt(max - 2) ?? 0) > 0xff_ff ? max - 2 : max - 1;
  return `${flat.slice(0, end)}…`;
};

const fresh = (): Turn => ({
  notifies: [],
  after: [],
  reply: '',
  askAfterLastNotify: false,
  told: false,
});

const pushOf = (t: Turn): ReplyPush | null => {
  if (t.told || t.reply.trim() === '') return null;
  const question = trailingQuestion({
    text: t.after.join('\n'),
    askAfterLastNotify: t.askAfterLastNotify,
    notifies: t.notifies,
  });
  return question === null
    ? { question: false, summary: clip(t.reply) }
    : { question: true, summary: clip(question) };
};

// `sources`: the running turn's sources (turn-provenance.ts), from the session's supervisor.
export const operatorReply = (sources: (session: string) => readonly string[]): OperatorReply => {
  const turns = new Map<string, Turn>();
  const left = new Map<string, ReplyPush>();
  const turnOf = (session: string): Turn => {
    const found = turns.get(session);
    if (found !== undefined) return found;
    const t = fresh();
    turns.set(session, t);
    return t;
  };
  const ended = (session: string, alerted: boolean): void => {
    const t = turns.get(session);
    turns.delete(session);
    if (t === undefined || alerted || !sources(session).includes('operator')) return;
    const push = pushOf(t);
    if (push !== null) left.set(session, push);
  };
  return {
    observe: (event, alerted) => {
      const { session } = event;
      // A subagent's lines are not the turn's reply.
      if (event.parent !== undefined) return;
      if (event.type === 'turn.started') {
        left.delete(session);
        turns.set(session, fresh());
      } else if (event.type === 'msg.assistant') {
        const t = turnOf(session);
        t.after.push(event.payload.text);
        t.reply = event.payload.text;
      } else if (event.type === 'notify') {
        const t = turnOf(session);
        t.notifies.push(event.payload);
        t.after = [];
        t.askAfterLastNotify = false;
        t.told ||= alerted || event.payload.level !== 'info';
      } else if (event.type === 'ask') turnOf(session).askAfterLastNotify = true;
      else if (event.type === 'turn.ended') ended(session, alerted);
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
