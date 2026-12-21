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
// to route to, so it reports to the phone. Since ADR 0061 a question or a report that needs the
// operator is pushed only when the agent asks (`push: true`, judged by the notifier), so this rule
// leaves only progress and one notice of the box's own:
// - a turn with `operator` provenance is judged as today (flat);
// - a notify on any other turn pushes nothing by itself; a wake turn's is held for the turn's end;
// - a wake turn that carried a waking entry and leaves the whole tree quiet pushes "everything
//   has stopped" (`always`), a notice of the box's own (ADR 0061 § 2.2), under `notifyOnAsk`;
// - neither box notice rings for a turn in which the agent pushed itself (`push: true` or urgent);
// - a relay (relay-marks.ts) is judged as today over its notifies, else as an idle;
// - any other waking turn that ends with no report and no question, and was not paused to compact
//   (ADR 0055), pushes its reply tail (`always`), a notice of the box's own too;
// - any other wake turn's end, and every wake turn's idle, push nothing. A wake turn the operator
//   joined is judged as today, over the notifies it held back.

// What § 6's digest flush reads too: a flush due below keeps the tree from being quiet.
export interface MarshalOptions extends DigestFlushOptions {
  inbox: InboxStore;
  marks: RoutingMarks;
  // § 4's quiet test beyond running and asking: holds and open tasks (subtree-quiet.ts).
  quiet: QuietProbe;
}

const flat: PhoneVerdict = { kind: 'flat' };
const mute: PhoneVerdict = { kind: 'mute' };

const push = (on: readonly ('idle' | 'done')[] | 'always', type: string, summary: string) =>
  ({ kind: 'push', on, message: { type, summary } }) as const;

type Notify = EventPayloads['notify'];

// A notify a wake turn held back.
export interface Held {
  n: Notify;
}

const needsNone = (n: Notify): boolean => parseReport(n.summary)?.needsNone !== false;

// A notify of the field marshal's turn: as today on the operator's turn, else nothing by itself.
const notify = (turn: OpenTurn | null): PhoneVerdict =>
  turn?.sources.includes('operator') === true ? flat : mute;

const selfOnly = (sources: readonly string[]): boolean =>
  sources.length === 1 && sources[0] === 'self';

// What the idle after a turn with these sources gets.
const idle = (sources: readonly string[]): PhoneVerdict => {
  if (sources.includes('operator')) return flat;
  return selfOnly(sources) || sources.includes('wake') ? mute : flat;
};

// A notify the agent pushed itself (`push: true` or urgent, judged by the notifier when it came):
// a turn's end never pushes it again.
const chosen = (n: Notify): boolean => n.push === true || n.urgent === true;

// Today's rule over these notifies as one push: the last plain `done` (progress, ADR 0060 § 1)
// the agent did not push itself; null for none. A `blocked` or a report with a `needs:` is the
// agent's to push.
const today = (items: readonly Held[]) => {
  const told = items.findLast((h) => h.n.level === 'done' && needsNone(h.n) && !chosen(h.n));
  if (told === undefined) return null;
  return push(['done'], 'notify', told.n.summary);
};

// The first notify after the operator joined a wake turn (`n`, judged `verdict`): today's rule
// over the held ones and it together, else its own verdict.
const joined = (verdict: PhoneVerdict, held: readonly Held[], n: Notify): PhoneVerdict =>
  today([...held, { n }]) ?? verdict;

// A wake turn's end with no operator in it.
const wakeEnd = (o: MarshalOptions, tree: TreeIndex, session: string, turn: OpenTurn) => {
  const carried = wakeQuestion.latest(o.inbox, session);
  // Spent whatever the turn's verdict, so a later wake is never taken for this relay.
  const relay = relayMarks.carried(o.marks, tree, session, carried);
  const outcome = turn.outcome();
  const text = outcome?.text ?? '';
  // The agent pushed in this turn itself, by a notify or flux_push (ADR 0063 § 3): the box's own
  // notice for its end would ring twice, so it goes to the feed only (ADR 0061 § 2.2).
  const pushed = turn.pushed || turn.notifies.some(chosen);
  if (
    carried.some((e) => e.waking) &&
    subtreeQuiet.quiet(tree, o.inbox, session, o.quiet, { flush: o })
  ) {
    const stopped = text === '' ? 'Everything has stopped' : `Everything has stopped. ${text}`;
    return pushed ? mute : push('always', 'notify', stopped);
  }
  if (relay) {
    const items = turn.notifies.map((n) => ({ n }));
    return today(items) ?? push(['idle'], 'session.state', 'Agent finished');
  }
  // A waking turn that ended with no report and no question, in a notify or ending its reply: the
  // agent said nothing it could push, so the box tells the operator, with the reply tail (ADR 0061
  // § 2.2). A turn paused to compact (ADR 0055) is not waking: its missing report is no prompt.
  if (outcome?.waking === true && !outcome.reported && outcome.asked === null && !turn.asks) {
    return pushed ? mute : push('always', 'notify', text);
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
  held: readonly Held[],
) => {
  const { sources } = turn;
  if (!sources.includes('wake')) return flat;
  if (!sources.includes('operator')) return wakeEnd(o, tree, session, turn);
  relayMarks.carried(o.marks, tree, session, wakeQuestion.latest(o.inbox, session));
  return today(held) ?? flat;
};

export const marshalPhone: {
  notify: typeof notify;
  idle: typeof idle;
  joined: typeof joined;
  ended: typeof ended;
} = { notify, idle, joined, ended };
