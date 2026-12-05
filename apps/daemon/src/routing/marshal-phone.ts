import type { EventPayloads } from '@flux/protocol';

import type { TreeIndex } from '../tree/tree-index.ts';
import type { InboxStore } from './create-inbox-store.ts';
import type { RoutingMarks } from './create-routing-marks.ts';
import type { InboxEntry } from './inbox-entry.ts';
import { parseReport } from './parse-report.ts';
import type { OpenTurn, PhoneVerdict } from './phone-verdict.ts';
import { relayMarks } from './relay-marks.ts';
import { subtreeQuiet } from './subtree-quiet.ts';

// The field marshal's own phone rules (ADR 0042 §§ 13, 19), an orphan's too: it has no ancestor
// to route to, so it reports to the phone. A turn with `operator` provenance qualifies as today.
// Otherwise:
// - a notify qualifies under `notifyOnAsk` or `notifyOnDone` only when it asks something (a
//   `blocked`, or a `needs:` other than `none`) that is not a § 19 repeat; a `done` with
//   `needs: none` or an `info` does not;
// - a `self` turn pushes nothing;
// - a wake turn's stamp waits for its end, carried on the frame that ends it (§ 19's Phone
//   setting), and its idle pushes nothing. A relay (relay-marks.ts) qualifies as today. One that
//   carried a waking entry and leaves the whole tree quiet always qualifies: "everything has
//   stopped". Else its new question qualifies as a notify's would, and a turn with no passing
//   report and no question qualifies under `notifyOnAsk`, carrying the reply tail.

export interface MarshalOptions {
  inbox: InboxStore;
  marks: RoutingMarks;
}

const flat: PhoneVerdict = { kind: 'flat' };
const mute: PhoneVerdict = { kind: 'mute' };
const asking = ['ask', 'done'] as const;

const push = (on: readonly ('ask' | 'idle' | 'done')[] | 'always', type: string, summary: string) =>
  ({ kind: 'push', on, message: { type, summary } }) as const;

const question = (n: EventPayloads['notify']): boolean => {
  if (n.level === 'blocked') return true;
  const report = parseReport(n.summary);
  return report !== null && !report.needsNone;
};

const selfOnly = (sources: readonly string[]): boolean =>
  sources.length === 1 && sources[0] === 'self';

// A repeat: the session's question is still pending from an earlier turn, or this turn already
// asked one (§ 19).
const notify = (
  o: MarshalOptions,
  session: string,
  n: EventPayloads['notify'],
  turn: OpenTurn | null,
) => {
  const sources = turn?.sources ?? [];
  if (sources.includes('operator')) return flat;
  if (selfOnly(sources) || sources.includes('wake') || !question(n)) return mute;
  const asked = turn?.notifies.some((m) => question(m)) === true;
  return o.marks.has(session, 'pending') || asked ? mute : push(asking, 'notify', n.summary);
};

// What the idle after a turn with these sources gets.
const idle = (sources: readonly string[]): PhoneVerdict => {
  if (sources.includes('operator')) return flat;
  return selfOnly(sources) || sources.includes('wake') ? mute : flat;
};

// The entries of the manager's latest delivery: those sharing the highest `wakeSeq`.
const lastWake = (inbox: InboxStore, manager: string): InboxEntry[] => {
  const bound = inbox.entries(manager, ['in_flight', 'delivered']);
  const last = Math.max(-1, ...bound.map((e) => e.wakeSeq ?? -1));
  return bound.filter((e) => e.wakeSeq === last);
};

// A relay qualifies as today, once: its last `done` or `blocked`, else as an idle.
const asToday = (turn: OpenTurn): PhoneVerdict => {
  const told = turn.notifies.findLast((n) => n.level !== 'info');
  return told === undefined
    ? push(['idle'], 'session.state', 'Agent finished')
    : push(['done'], 'notify', told.summary);
};

const wakeEnd = (o: MarshalOptions, tree: TreeIndex, session: string, turn: OpenTurn) => {
  const carried = lastWake(o.inbox, session);
  if (relayMarks.carried(o.marks, tree, session, carried)) return asToday(turn);
  const outcome = turn.outcome();
  const text = outcome?.text ?? '';
  if (carried.some((e) => e.waking) && subtreeQuiet.quiet(tree, o.inbox, session)) {
    return push(
      'always',
      'notify',
      text === '' ? 'Everything has stopped' : `Everything has stopped. ${text}`,
    );
  }
  if (outcome?.asked === 'new') return push(asking, 'notify', text);
  if (outcome !== undefined && !outcome.reported && outcome.asked === null) {
    return push(['ask'], 'notify', text);
  }
  return mute;
};

// The frame that ends the turn: a wake turn's stamp; any other turn's end is judged as today.
const ended = (o: MarshalOptions, tree: TreeIndex, session: string, turn: OpenTurn) => {
  const { sources } = turn;
  if (sources.includes('operator') || !sources.includes('wake')) return flat;
  return wakeEnd(o, tree, session, turn);
};

export const marshalPhone: { notify: typeof notify; idle: typeof idle; ended: typeof ended } = {
  notify,
  idle,
  ended,
};
