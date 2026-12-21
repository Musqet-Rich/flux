import type { RoutePlan } from './route-plan.ts';
import type { QuietProbe } from './subtree-quiet.ts';

// § 22's idle lane (ADR 0042, R4), pure. A routed captain (not a `chain` manager, whose quiet is
// § 6's subtree completion) that ends a turn quiet under § 4's test, with no unconsumed write,
// raises `idle` ("idle, nothing queued"): a flag on that turn's entries (route-drafts.ts), waking,
// a § 19 repeat's included. A captain left active only by a hold or an open task raises it later,
// as an entry of its own (idle-watch.ts); one with a write waiting will run again.
// A turn that called `flux_report` raises none: its typed report already decided whether its
// manager wakes (ADR 0063 § 5.1, wake-rule.ts).

export interface IdleInput {
  chain: boolean;
  plan: RoutePlan;
  // The turn was interrupted by the operator (its entries are notes) or crashed.
  interrupted: boolean;
  crash: boolean;
  // The turn called `flux_report`.
  typed: boolean;
  // The turn reported nothing at all and was not paused to compact: its own `stopped` already
  // woke the manager (ADR 0063 § 5.2), so no later `idle` wakes it again.
  silent: boolean;
  // A write is waiting that no turn has taken yet.
  unconsumed: boolean;
  held: boolean;
  tasks: boolean;
}

export interface IdleCheck {
  // Quiet as the turn ends: its entries carry `idle`.
  quiet: boolean;
  // Active only by a hold or an open task: `idle` comes later, once quiet.
  later: boolean;
}

// Told each routed turn's check as the turn ends (idle-watch.ts).
export interface IdleSink {
  ended: (session: string, check: IdleCheck | null) => void;
}

// What the router's parts read for § 4's quiet test beyond a session's state (its hold and its
// open tasks), and where each routed turn's check goes.
export interface QuietParts {
  quiet: QuietProbe;
  idle: IdleSink;
}

const check = (i: IdleInput): IdleCheck | null => {
  if (i.chain || i.interrupted || i.crash || i.typed) return null;
  if (i.plan.kind !== 'senders' && i.plan.kind !== 'ancestor') return null;
  const quiet = !i.unconsumed && !i.held && !i.tasks;
  return { quiet, later: !quiet && !i.unconsumed && !i.silent };
};

export const idleLane: { check: typeof check } = { check };
