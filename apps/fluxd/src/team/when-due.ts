const minute = 60_000;

// Several that come together go into one wake.
const gather = 5000;
const pause = 2 * minute;
const longPause = 5 * minute;
// After so many in an hour the pause is the longer one.
const many = 10;
const hour = 60 * minute;
const rest = 30 * minute;

export interface Causes {
  // When the first of the reports and orders that wake was written. Nothing if there is none.
  readonly first?: number | undefined;
  // Whether one of these is not to wait for the longer pause.
  readonly isUrgent: boolean;
  // Since when each member rests that its manager is to be told of.
  readonly resting: readonly number[];
  // When the manager was last given something.
  readonly lastGiven?: number | undefined;
  // When it was given its wakes, at least those of the last hour.
  readonly wakes: readonly number[];
}

export interface Due {
  readonly at: number;
  readonly isRest: boolean;
}

// So long after a moment. A clock that was put back leaves moments that are yet to come. One that is
// further ahead than the wait is long is from before that, and is taken as long ago, or it would hold
// everything up until the clock has got there again.
const after = (moment: number, wait: number, now: number): number =>
  moment > now + wait ? -Infinity : moment + wait;

// Until when the last wakes hold back the next one.
const heldUntil = (wakes: readonly number[], isUrgent: boolean, now: number): number => {
  const times = wakes.filter((at) => at <= now + longPause).toSorted((a, b) => b - a);
  const last = times[0] ?? -Infinity;
  const tenth = times[many - 1] ?? -Infinity;
  if (isUrgent || tenth + hour <= now) return last + pause;
  // Once that one is an hour old there were fewer.
  return Math.max(last + pause, Math.min(last + longPause, tenth + hour));
};

// When a manager is to be woken next (6-director, 3.3). Nothing if there is no cause.
const next = (
  { first, isUrgent, resting, lastGiven = -Infinity, wakes }: Causes,
  now: number,
): Due | undefined => {
  if (first !== undefined) {
    const at = Math.max(after(first, gather, now), heldUntil(wakes, isUrgent, now));
    return { at, isRest: false };
  }
  if (resting.length === 0) return undefined;
  const rested = Math.min(...resting.map((since) => after(since, rest, now)));
  // It had the chance to look at them then.
  const at = Math.max(rested, after(lastGiven, rest, now), heldUntil(wakes, false, now));
  return { at, isRest: true };
};

// Whether a member that rests since then has done so for long enough to be told of.
const hasRested = (since: number, now: number): boolean => after(since, rest, now) <= now;

export const whenDue = { next, hasRested };
