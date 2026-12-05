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
  // The paced wake an `in_flight` entry is bound to: its start, and whether it rides along with
  // the operator's message; null when its row can't be read.
  wake: { at: number; ride: boolean } | null;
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

const stuck = (e: InboxEntry, i: ClockInput): boolean => {
  if (!e.waking) return false;
  if (e.state === 'queued') {
    return (
      e.failures >= failureLimit ||
      age(Date.parse(e.updatedAt), i) >= queuedMs ||
      age(Date.parse(e.arrivedAt), i) >= arrivedMs
    );
  }
  if (e.state !== 'in_flight' || i.wake === null || i.wake.ride) return false;
  return age(i.wake.at, i) >= inFlightMs;
};

const lastCallAt = (openedAt: number, timeoutAt: number): number =>
  Math.max(timeoutAt - 5 * minute, openedAt + 0.8 * (timeoutAt - openedAt));

export const stuckClock: { stuck: typeof stuck; lastCallAt: typeof lastCallAt } = {
  stuck,
  lastCallAt,
};
