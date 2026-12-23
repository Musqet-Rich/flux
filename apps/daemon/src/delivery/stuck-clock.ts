import type { InboxEntry } from '../routing/inbox-entry.ts';

// § 10's clock for one open entry (ADR 0042, ADR 0063 § 8), pure: one clock, for a wake not
// taken. A waking entry is stuck once it has been `queued` for 30 minutes since its outcome first
// arrived, or has failed delivery 3 times. An `in_flight` entry has been taken: its manager is in
// the wake turn, so it runs no clock. A need the operator has already been shown runs none either:
// the phone has it (`operatorPushed`). Time the manager spent held by a rate limit doesn't count,
// and nor does time it spent in a turn: it takes the wake when the turn ends. A single turn that
// has run for 2 hours may be hung, so what has waited 30 minutes behind it is stuck.

// A stretch of time, such as a rate-limit hold on the manager or a turn of its own; `to` is the
// current time for one still running.
export interface Span {
  from: number;
  to: number;
}

export interface ClockInput {
  now: number;
  holds: readonly Span[];
  // The manager's turns, oldest first; read only for an entry old enough to be stuck.
  turns: () => readonly Span[];
  // No clock runs from before this: the manager's breaker reset then (§ 11), so its entries start
  // afresh, as § 12 resets every clock when deliveries resume; 0 when none.
  floor: number;
}

const minute = 60_000;
const untakenMs = 30 * minute;
const failureLimit = 3;
const longTurnMs = 120 * minute;

// Time since `since`, less what `spans` cover of it, a stretch two of them share taken off once.
const age = (since: number, now: number, spans: readonly Span[]): number => {
  let left = now - since;
  let seen = since;
  for (const s of spans.toSorted((a, b) => a.from - b.from)) {
    const from = Math.max(s.from, seen);
    const to = Math.min(s.to, now);
    if (to <= from) continue;
    left -= to - from;
    seen = to;
  }
  return left;
};

const untaken = (since: number, i: ClockInput): boolean => {
  if (age(since, i.now, i.holds) < untakenMs) return false;
  const turns = i.turns();
  const last = turns.at(-1);
  if (last !== undefined && last.to >= i.now && last.to - last.from >= longTurnMs) return true;
  return age(since, i.now, [...i.holds, ...turns]) >= untakenMs;
};

// A `context-high` entry whose wake has failed `failureLimit` times: it is dropped, not escalated
// (create-escalation.ts), so a wake that cannot succeed is not retried for ever.
const spent = (e: InboxEntry): boolean =>
  e.waking && e.kind === 'context-high' && e.state === 'queued' && e.failures >= failureLimit;

// An entry held not deliverable (`stuckExempt`, left by an older build that folded a nudge
// failure into an idle push; the daemon's start releases it) runs no clock: it starts when it is
// released (create-inbox-store.ts `release`). A `context-high` entry runs none either: context
// housekeeping is never pushed (ADR 0060 § 1), so escalating it would take it from the manager's
// inbox to nowhere; it stays, and the manager's wake and the session's mark carry it, until it is
// spent.
const stuck = (e: InboxEntry, i: ClockInput): boolean => {
  if (!e.waking || e.stuckExempt || e.kind === 'context-high' || e.state !== 'queued') return false;
  if (e.operatorPushed) return false;
  return e.failures >= failureLimit || untaken(Math.max(Date.parse(e.arrivedAt), i.floor), i);
};

export const stuckClock: { stuck: typeof stuck; spent: typeof spent } = { stuck, spent };
