import type { EventPayloads } from '@flux/protocol';

import type { TreeIndex } from '../tree/tree-index.ts';
import type { DigestFlushOptions } from './digest-flush.ts';
import type { InboxStore } from './create-inbox-store.ts';
import type { RoutingMarks } from './create-routing-marks.ts';
import { parseReport } from './parse-report.ts';
import type { OpenTurn, PhoneVerdict } from './phone-verdict.ts';
import { relayMarks } from './relay-marks.ts';
import type { QuietProbe } from './subtree-quiet.ts';
import { subtreeQuiet } from './subtree-quiet.ts';
import { wakeQuestion } from './wake-question.ts';

// The field marshal's own phone rules (ADR 0042 §§ 13, 19), an orphan's too: it has no ancestor
// to route to, so it reports to the phone. A notify's question (a `blocked`, or a `needs:` other
// than `none`) that is not a § 19 repeat qualifies under `notifyOnAsk` or `notifyOnDone`, on any
// turn. Otherwise:
// - a turn with `operator` provenance qualifies as today;
// - a `self` turn pushes nothing, nor does a quiet `done` or an `info` on any other turn;
// - a wake turn's stamp waits for its end, carried on the frame that ends it (§ 19's Phone
//   setting), and its idle pushes nothing. One that carried a waking entry and leaves the whole
//   tree quiet always qualifies: "everything has stopped". A relay (relay-marks.ts) pushes its new
//   question, else qualifies as today. Else its new question qualifies as a notify's would, and a
//   waking turn with no report and no question qualifies under `notifyOnAsk`, carrying the reply
//   tail; one paused to compact (ADR 0055) pushes nothing. A wake turn the operator joined is
//   judged as today, over the notifies it held back.

// What § 6's digest flush reads too: a flush due below keeps the tree from being quiet.
export interface MarshalOptions extends DigestFlushOptions {
  inbox: InboxStore;
  marks: RoutingMarks;
  // § 4's quiet test beyond running and asking: holds and open tasks (subtree-quiet.ts).
  quiet: QuietProbe;
}

const flat: PhoneVerdict = { kind: 'flat' };
const mute: PhoneVerdict = { kind: 'mute' };
const asking = ['ask', 'done'] as const;

const push = (on: readonly ('ask' | 'idle' | 'done')[] | 'always', type: string, summary: string) =>
  ({ kind: 'push', on, message: { type, summary } }) as const;

type Notify = EventPayloads['notify'];

// A notify a wake turn held back, and whether it was a § 19 repeat when it came.
export interface Held {
  n: Notify;
  repeat: boolean;
}

const needs = (n: Notify): boolean => {
  const report = parseReport(n.summary);
  return report !== null && !report.needsNone;
};

// A question, as the router counts one (turn-outcome.ts `questionOf`): a `blocked`, or an `info`
// whose `needs:` is not `none`. A `done` with a `needs:` is a report, judged on its own.
const question = (n: Notify): boolean => n.level === 'blocked' || (n.level === 'info' && needs(n));

const selfOnly = (sources: readonly string[]): boolean =>
  sources.length === 1 && sources[0] === 'self';

// A question's repeat (§ 19): the session's question is still pending from an earlier turn, or
// one was asked since the operator's last write or answer reached it (`asked`, phone-rule.ts). A
// repeat pushes nothing. A `done` is no question: on the operator's turn it reports as today
// whatever its `needs:` says, and on another one whose `needs:` is not `none` qualifies under
// `notifyOnDone` on its own (§ 13). A wake turn's notify waits for the turn's end.
const notify = (
  o: MarshalOptions,
  session: string,
  n: Notify,
  turn: OpenTurn | null,
  asked: boolean,
) => {
  const sources = turn?.sources ?? [];
  const operator = sources.includes('operator');
  if (!operator && (selfOnly(sources) || sources.includes('wake'))) return mute;
  const fresh = !o.marks.has(session, 'pending') && !asked;
  if (question(n)) return fresh ? push(asking, 'notify', n.summary) : mute;
  if (operator) return flat;
  return n.level === 'done' && needs(n) ? push(['done'], 'notify', n.summary) : mute;
};

// Whether a notify a wake turn holds back is a repeat: a question while one is pending or was
// pushed since the operator's last write, unless the wake carried a new question from below.
// That exception is the router's too (route-turn.ts `wakeCarried`), so the outcome a relay or a
// wake end reads already applies it; here it is applied to each held notify as it comes.
const heldRepeat = (o: MarshalOptions, session: string, n: Notify, asked: boolean): boolean =>
  question(n) &&
  (o.marks.has(session, 'pending') || asked) &&
  !wakeQuestion.carried(o.inbox, session);

// A push of a question: it makes any later question a repeat until the operator writes.
const asks = (verdict: PhoneVerdict): boolean =>
  verdict.kind === 'push' && verdict.on !== 'always' && verdict.on.includes('ask');

// What the idle after a turn with these sources gets.
const idle = (sources: readonly string[]): PhoneVerdict => {
  if (sources.includes('operator')) return flat;
  return selfOnly(sources) || sources.includes('wake') ? mute : flat;
};

// A held item that needs the operator (ADR 0060 § 1): a report whose `needs:` is not `none`, or
// a `blocked` that is no repeat.
const needsOperator = (h: Held): boolean =>
  (h.n.level === 'done' && needs(h.n)) || (h.n.level === 'blocked' && !h.repeat);

// Today's rule over these notifies, with § 19's question rule, as one push: the last question
// that is no repeat, else the last item that needs the operator ("needs you"), else the last
// plain `done` (progress); null for none.
const today = (items: readonly Held[]) => {
  const asked = items.findLast((h) => !h.repeat && question(h.n));
  if (asked !== undefined) return push(asking, 'notify', asked.n.summary);
  const told =
    items.findLast((h) => needsOperator(h)) ?? items.findLast((h) => h.n.level === 'done');
  if (told === undefined) return null;
  const pushed = push(['done'], 'notify', told.n.summary);
  return needsOperator(told) ? pushed : { ...pushed, progress: true as const };
};

// The first notify after the operator joined a wake turn (`n`, judged `verdict`): its own push,
// else today's rule over the held ones and it together (a held question wins, else the newest
// `done` or `blocked`), else its own verdict. A question pushed here sets the session's `asked`
// flag (phone-rule.ts), so a later one is a repeat until the operator writes or answers.
const joined = (verdict: PhoneVerdict, held: readonly Held[], n: Notify): PhoneVerdict =>
  verdict.kind === 'push'
    ? verdict
    : (today([...held, { n, repeat: verdict.kind === 'mute' }]) ?? verdict);

// Whether the turn's new question still goes: a held question that was no repeat when it came,
// or, with no held question (a trailing one, which always follows any ask), nothing asked since
// the operator's last write or answer.
const freshQuestion = (held: readonly Held[], asked: boolean): boolean =>
  held.some((h) => !h.repeat && question(h.n)) || (!asked && held.every((h) => !question(h.n)));

// A relay: its new question (a `needs:`, a trailing one), else as today, else as an idle.
const relayed = (
  turn: OpenTurn,
  outcome: ReturnType<OpenTurn['outcome']>,
  kept: { held: readonly Held[]; asked: boolean },
) => {
  if (outcome?.asked === 'new' && freshQuestion(kept.held, kept.asked)) {
    return push(asking, 'notify', outcome.text);
  }
  // Any question the outcome did not count as new was a repeat; a `done` reports as today.
  const items = turn.notifies.map((n) => ({ n, repeat: question(n) }));
  return today(items) ?? push(['idle'], 'session.state', 'Agent finished');
};

// A wake end with no fresh question to push still reports its last held `done` whose `needs:`
// is not `none`, which qualifies on its own on every turn; a quiet `done` or an idle does not
// (§ 13).
const reportOf = (held: readonly Held[]): PhoneVerdict => {
  const told = held.findLast((h) => h.n.level === 'done' && needs(h.n));
  return told === undefined ? mute : push(['done'], 'notify', told.n.summary);
};

// `kept`: the notifies the turn held, and whether a question (an ask) already went to the phone
// since the operator's last write or answer (§ 19).
const wakeEnd = (
  o: MarshalOptions,
  tree: TreeIndex,
  session: string,
  turn: OpenTurn,
  kept: { held: readonly Held[]; asked: boolean },
) => {
  const carried = wakeQuestion.latest(o.inbox, session);
  // Spent whatever the turn's verdict, so a later wake is never taken for this relay.
  const relay = relayMarks.carried(o.marks, tree, session, carried);
  const outcome = turn.outcome();
  const text = outcome?.text ?? '';
  if (
    carried.some((e) => e.waking) &&
    subtreeQuiet.quiet(tree, o.inbox, session, o.quiet, { flush: o })
  ) {
    const stopped = text === '' ? 'Everything has stopped' : `Everything has stopped. ${text}`;
    return push('always', 'notify', stopped);
  }
  if (relay) return relayed(turn, outcome, kept);
  if (outcome?.asked === 'new' && freshQuestion(kept.held, kept.asked)) {
    return push(asking, 'notify', text);
  }
  const report = reportOf(kept.held);
  if (report.kind === 'push') return report;
  // A turn paused to compact (ADR 0055) is not waking: its missing report is no prompt.
  if (outcome?.waking === true && !outcome.reported && outcome.asked === null) {
    return push(['ask'], 'notify', text);
  }
  return mute;
};

// The frame that ends the turn: a wake turn's stamp; any other turn's end is judged as today. A
// wake turn the operator joined has the operator's answer already: its relay is spent, and the
// notifies held back (`held`, empty once a notify after the join carried them) are judged as
// today.
const ended = (
  o: MarshalOptions,
  tree: TreeIndex,
  session: string,
  turn: OpenTurn,
  kept: { held: readonly Held[]; asked: boolean },
) => {
  const { sources } = turn;
  if (!sources.includes('wake')) return flat;
  if (!sources.includes('operator')) return wakeEnd(o, tree, session, turn, kept);
  relayMarks.carried(o.marks, tree, session, wakeQuestion.latest(o.inbox, session));
  return today(kept.held) ?? flat;
};

export const marshalPhone: {
  notify: typeof notify;
  heldRepeat: typeof heldRepeat;
  asks: typeof asks;
  idle: typeof idle;
  joined: typeof joined;
  ended: typeof ended;
} = { notify, heldRepeat, asks, idle, joined, ended };
