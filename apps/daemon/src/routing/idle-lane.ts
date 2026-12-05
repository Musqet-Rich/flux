import type { RoutePlan } from './route-plan.ts';
import type { QuietProbe } from './subtree-quiet.ts';

// § 22's idle lane (ADR 0042, R4), pure. A routed captain (not a `chain` manager, whose quiet is
// § 6's subtree completion) that ends a turn quiet under § 4's test, with no unconsumed write,
// raises `idle` ("idle, nothing queued"): a flag on that turn's entries (route-drafts.ts), which
// keep their own waking (an `each` send's outcome wakes, a `batch` one's quiet done is digest). A
// captain left active only by a hold or an open task raises it later, as an entry of its own
// (idle-watch.ts), digest when every send of that turn was `batch`; one with a write waiting
// will run again.

export interface IdleInput {
  chain: boolean;
  plan: RoutePlan;
  // The turn was interrupted by the operator (its entries are notes) or crashed.
  interrupted: boolean;
  crash: boolean;
  // A write is waiting that no turn has taken yet.
  unconsumed: boolean;
  held: boolean;
  tasks: boolean;
  // Every manager send in the turn was `batch`.
  batch: boolean;
}

export interface IdleCheck {
  // Quiet as the turn ends: its entries carry `idle`.
  quiet: boolean;
  // Active only by a hold or an open task: `idle` comes later, once quiet.
  later: boolean;
  batch: boolean;
}

// Told each routed turn's check as the turn ends (idle-watch.ts).
export interface IdleSink {
  ended: (session: string, check: IdleCheck | null) => void;
  // An `idle` waits for the session, from a turn whose sends were all `batch`.
  pendingBatch: (session: string) => boolean;
}

// What the router's parts read for § 4's quiet test beyond a session's state (its hold and its
// open tasks), and where each routed turn's check goes.
export interface QuietParts {
  quiet: QuietProbe;
  idle: IdleSink;
}

const check = (i: IdleInput): IdleCheck | null => {
  if (i.chain || i.interrupted || i.crash) return null;
  if (i.plan.kind !== 'senders' && i.plan.kind !== 'ancestor') return null;
  const quiet = !i.unconsumed && !i.held && !i.tasks;
  return { quiet, later: !quiet && !i.unconsumed, batch: i.batch };
};

export const idleLane: { check: typeof check } = { check };
