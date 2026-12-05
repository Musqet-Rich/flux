// A `chain` manager's auto-compact (ADR 0042 § 12), pure. A manager turn that ends above its
// trigger makes its compaction due. The trigger starts at 100k; after each successful compaction
// it is the larger of 100k and that compaction's size plus 50k, capped 20k below the red line in
// force when it is checked, so it always fires before red and never on every wake. A compaction
// that leaves the manager above the cap less 20k switches auto-compact off until a `/clear`, a
// later compaction landing lower, or a red line raised far enough. A failed compaction clears the
// due flag and moves the trigger to the size it failed at plus 50k, uncapped, so it retries only
// after growth; three errored attempts in a row count as one failure.

export interface AutoCompactState {
  // The trigger before the cap; null for the 100k floor.
  trigger: number | null;
  // A failure's trigger is not capped at red - 20k.
  uncapped: boolean;
  // The last successful compaction's size, judged at the first reading after it.
  post: number | null;
  due: boolean;
  // Errored attempts in a row (a usage limit, a transient API error).
  errors: number;
}

export type Ran = 'succeeded' | 'failed' | 'errored';

const floor = 100_000;
const growth = 50_000;
const margin = 20_000;
const erroredLimit = 3;

const fresh: AutoCompactState = {
  trigger: null,
  uncapped: false,
  post: null,
  due: false,
  errors: 0,
};

const cap = (red: number): number => red - margin;

const off = (s: AutoCompactState, red: number): boolean =>
  s.post !== null && s.post > cap(red) - margin;

const trigger = (s: AutoCompactState, red: number): number => {
  const raw = s.trigger ?? floor;
  return s.uncapped ? raw : Math.min(raw, cap(red));
};

// A manager turn (not a `self` one) ended at `size`.
const turnEnded = (s: AutoCompactState, size: number, red: number): AutoCompactState =>
  !s.due && !off(s, red) && size > trigger(s, red) ? { ...s, due: true } : s;

// Any successful compaction, at its first reading.
const landed = (post: number): AutoCompactState => ({
  trigger: Math.max(floor, post + growth),
  uncapped: false,
  post,
  due: false,
  errors: 0,
});

const failed = (s: AutoCompactState, size: number): AutoCompactState => ({
  ...s,
  trigger: size + growth,
  uncapped: true,
  due: false,
  errors: 0,
});

// The daemon's compaction ended; an errored one leaves the due flag and trigger, and the third in
// a row is a failure. `outcome` is what it counts as.
const ran = (
  s: AutoCompactState,
  outcome: Ran,
  size: number,
): { next: AutoCompactState; outcome: Ran } => {
  if (outcome === 'succeeded') return { next: { ...s, due: false, errors: 0 }, outcome };
  if (outcome === 'errored' && s.errors + 1 < erroredLimit) {
    return { next: { ...s, errors: s.errors + 1 }, outcome };
  }
  return { next: failed(s, size), outcome: 'failed' };
};

export const autoCompactRules: {
  fresh: AutoCompactState;
  off: typeof off;
  trigger: typeof trigger;
  turnEnded: typeof turnEnded;
  landed: typeof landed;
  ran: typeof ran;
} = { fresh, off, trigger, turnEnded, landed, ran };
