import type { TreeIndex } from '../tree/tree-index.ts';
import type { DigestFlushOptions } from './digest-flush.ts';
import type { InboxStore } from './create-inbox-store.ts';
import type { RoutingMarks } from './create-routing-marks.ts';
import type { OpenTurn, PhoneVerdict } from './phone-verdict.ts';
import { relayMarks } from './relay-marks.ts';
import type { QuietProbe } from './subtree-quiet.ts';
import { subtreeQuiet } from './subtree-quiet.ts';
import { wakeQuestion } from './wake-question.ts';

// The top manager's own phone rules (ADR 0042 §§ 13, 19), an orphan's too: it has no ancestor to
// route to, so it is the one that pages (ADR 0063 § 8). The agent pages by flux_push (judged by
// the notifier), so this rule leaves only progress and one notice of the box's own:
// - a turn with `operator` provenance is judged as today (flat);
// - a wake turn that carried a waking entry and leaves the whole tree quiet pushes "everything
//   has stopped" (`always`), a notice of the box's own (ADR 0061 § 2.2), under `notifyOnAsk`;
// - that notice does not ring for a turn in which the agent rang itself with flux_push;
// - a relay (relay-marks.ts) pushes "Agent finished" as an idle;
// - any other wake turn's end (a silent one's too: ADR 0063 § 8), and every wake turn's idle, push
//   nothing.

// What § 6's digest flush reads too: a flush due below keeps the tree from being quiet.
export interface MarshalOptions extends DigestFlushOptions {
  inbox: InboxStore;
  marks: RoutingMarks;
  // § 4's quiet test beyond running and asking: holds and open tasks (subtree-quiet.ts).
  quiet: QuietProbe;
}

const flat: PhoneVerdict = { kind: 'flat' };
const wakeFlat: PhoneVerdict = { kind: 'flat', wake: true };
const mute: PhoneVerdict = { kind: 'mute' };

const push = (on: readonly ('idle' | 'done')[] | 'always', type: string, summary: string) =>
  ({ kind: 'push', on, message: { type, summary } }) as const;

const selfOnly = (sources: readonly string[]): boolean =>
  sources.length === 1 && sources[0] === 'self';

// What the idle after a turn with these sources gets.
const idle = (sources: readonly string[]): PhoneVerdict => {
  if (sources.includes('operator')) return flat;
  return selfOnly(sources) || sources.includes('wake') ? mute : flat;
};

// A wake turn's end with no operator in it.
const wakeEnd = (o: MarshalOptions, tree: TreeIndex, session: string, turn: OpenTurn) => {
  const carried = wakeQuestion.latest(o.inbox, session);
  // Spent whatever the turn's verdict, so a later wake is never taken for this relay.
  const relay = relayMarks.carried(o.marks, tree, session, carried);
  const text = turn.outcome()?.text ?? '';
  if (
    carried.some((e) => e.waking) &&
    subtreeQuiet.quiet(tree, o.inbox, session, o.quiet, { flush: o })
  ) {
    const stopped = text === '' ? 'Everything has stopped' : `Everything has stopped. ${text}`;
    // The agent rang in this turn itself with flux_push (ADR 0063 § 3): the box's own notice for
    // its end would ring twice, so it goes to the feed only (ADR 0061 § 2.2).
    return turn.pushed ? mute : push('always', 'notify', stopped);
  }
  if (relay) return push(['idle'], 'session.state', 'Agent finished');
  // Any other wake turn's end is the agent's to push, by flux_push (ADR 0063 § 8): the box adds
  // no notice of its own, so a silent wake turn rings nothing.
  return mute;
};

// The frame that ends the turn: a wake turn's stamp; any other turn's end is judged as today. A
// wake turn the operator joined has the operator's answer already: its relay is spent, and it is
// judged as today, marked `wake` so a crash in it is left to delivery's down page.
const ended = (o: MarshalOptions, tree: TreeIndex, session: string, turn: OpenTurn) => {
  const { sources } = turn;
  if (!sources.includes('wake')) return flat;
  if (!sources.includes('operator')) return wakeEnd(o, tree, session, turn);
  relayMarks.carried(o.marks, tree, session, wakeQuestion.latest(o.inbox, session));
  return wakeFlat;
};

export const marshalPhone: { idle: typeof idle; ended: typeof ended } = { idle, ended };
