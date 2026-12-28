import type { Entry } from './entry.ts';

type Stamped = Pick<Entry, 'log' | 'seq' | 'stamp' | 'term'>;

// The stamp of the next entry: the later of the box's clock and one more than the highest stamp it
// has seen (1-log, 2.2). It stays a number that can be written, even if some box claimed the
// highest there is; from then on `log` decides.
const next = (clock: number, highestSeen: number): number =>
  Math.min(Math.max(clock, highestSeen + 1), Number.MAX_SAFE_INTEGER);

// By UTF-16 unit, never by language, so that every box and browser agrees.
const byText = (a: string, b: string): number => {
  if (a === b) return 0;
  return a < b ? -1 : 1;
};

// Which of two versions of one value is in force: the later in this order (1-log, 2.3).
const byForce = (a: Stamped, b: Stamped): number =>
  (a.term ?? 0) - (b.term ?? 0) || a.stamp - b.stamp || byText(a.log, b.log);

// The order of entries inside a session, the same on every box (1-log, 2.2). Entries of one step
// have stamps of their own, so `seq` only parts what a faulty box stamped alike.
const inSession = (a: Stamped, b: Stamped): number => byForce(a, b) || a.seq - b.seq;

export const stamps: { next: typeof next; byForce: typeof byForce; inSession: typeof inSession } = {
  next,
  byForce,
  inSession,
};
