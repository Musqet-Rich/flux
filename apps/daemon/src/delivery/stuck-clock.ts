import type { InboxEntry } from '../routing/inbox-entry.ts';

// § 10's clocks for one open entry (ADR 0042), pure. A waking entry is stuck once it has been
// `queued` for 10 minutes (from when it last became queued: made, or sent back by a failed wake)
// or 30 minutes since its outcome first arrived, or `in_flight` for 15 minutes in a paced wake, or
// has failed delivery 3 times. Entries riding along with the operator's message (`wake.operator`)
// are never stuck: the operator is present. Time the manager spent held by a rate limit doesn't
// count. A routed ask's last call is the later of 5 minutes before its timeout and 80% of the way
// to it.

// A rate-limit hold on the manager; `to` is the current time for one still running.
export interface Hold {
  from: number;
  to: number;
}

export interface ClockInput {
  now: number;
  holds: readonly Hold[];
  // The wake an `in_flight` entry is bound to: its start, and whether it rides along with the
  // operator's message; null when its row can't be read, when the entry's own `updatedAt` (set as
  // it went in flight) stands in for a paced wake's start, so the clock still fires. A ride whose
  // row can't be read is then timed as a paced wake and escalates as stuck at 15 minutes: an
  // accepted cost (G42), since the row is written in the transaction that moved the entry, so
  // only a damaged log loses it, and a wrong push beats a wake that never ends going unseen.
  wake: { at: number; ride: boolean } | null;
  // No clock runs from before this: the manager's breaker reset then (§ 11), so its entries start
  // afresh, as § 12 resets every clock when deliveries resume; 0 when none.
  floor: number;
}

const minute = 60_000;
const queuedMs = 10 * minute;
const arrivedMs = 30 * minute;
const inFlightMs = 15 * minute;
const failureLimit = 3;

const heldWithin = (holds: readonly Hold[], from: number, to: number): number =>
  holds.reduce((sum, h) => sum + Math.max(0, Math.min(h.to, to) - Math.max(h.from, from)), 0);

// Time since `since`, less the time held by a rate limit.
const age = (since: number, i: ClockInput): number =>
  i.now - since - heldWithin(i.holds, since, i.now);

// A `context-high` entry whose wake has failed `failureLimit` times: it is dropped, not escalated
// (create-escalation.ts), so a wake that cannot succeed is not retried for ever.
const spent = (e: InboxEntry): boolean =>
  e.waking && e.kind === 'context-high' && e.state === 'queued' && e.failures >= failureLimit;

// An entry held not deliverable (`stuckExempt`, left by an older build that folded a nudge
// failure into an idle push; the daemon's start releases it) runs no clock: both start when it is
// released (create-inbox-store.ts `release`). A `context-high` entry runs none either: context
// housekeeping is never pushed (ADR 0060 § 1), so escalating it would take it from the manager's
// inbox to nowhere; it stays, and the manager's wake and the session's mark carry it, until it is
// spent.
const stuck = (e: InboxEntry, i: ClockInput): boolean => {
  if (!e.waking || e.stuckExempt || e.kind === 'context-high') return false;
  const from = (at: string): number => Math.max(Date.parse(at), i.floor);
  if (e.state === 'queued') {
    return (
      e.failures >= failureLimit ||
      age(from(e.updatedAt), i) >= queuedMs ||
      age(from(e.arrivedAt), i) >= arrivedMs
    );
  }
  if (e.state !== 'in_flight' || i.wake?.ride === true) return false;
  return age(i.wake?.at ?? from(e.updatedAt), i) >= inFlightMs;
};

const lastCallAt = (openedAt: number, timeoutAt: number): number =>
  Math.max(timeoutAt - 5 * minute, openedAt + 0.8 * (timeoutAt - openedAt));

export const stuckClock: {
  stuck: typeof stuck;
  spent: typeof spent;
  lastCallAt: typeof lastCallAt;
} = { stuck, spent, lastCallAt };
