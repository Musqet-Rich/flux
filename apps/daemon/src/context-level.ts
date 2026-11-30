import type { ContextLevel } from '@flux/protocol';

// A session's context level (ADR 0042 § 20), pure. Two thresholds from settings, each capped when
// the box knows the model's window (high at 75% of it, red at 90%), so the levels still mean
// something on a small window. A level is lowered only by a size at least 20% below the threshold
// of the level being lowered from, one level at a time, so a session hovering at a threshold as
// tool results come and go is not flagged again on every reading.

export interface Thresholds {
  high: number;
  red: number;
}

// The settings' defaults: 150k is the operator's own rule, 300k the point past which a session
// has clearly been left to grow.
const defaults: Thresholds = { high: 150_000, red: 300_000 };

const ranks: Record<ContextLevel, number> = { ok: 0, high: 1, red: 2 };

const rank = (level: ContextLevel): number => ranks[level];

const effective = (t: Thresholds, window: number | null): Thresholds =>
  window === null
    ? t
    : {
        high: Math.min(t.high, Math.floor(window * 0.75)),
        red: Math.min(t.red, Math.floor(window * 0.9)),
      };

const of = (tokens: number | null, t: Thresholds, window: number | null): ContextLevel => {
  if (tokens === null) return 'ok';
  const { high, red } = effective(t, window);
  if (tokens > red) return 'red';
  return tokens > high ? 'high' : 'ok';
};

// One step down per threshold the size sits 20% under, stopping at the first it does not.
const lowered = (
  level: ContextLevel,
  tokens: number,
  t: Thresholds,
  window: number | null,
): ContextLevel => {
  const { high, red } = effective(t, window);
  let next = level;
  if (next === 'red' && tokens <= red * 0.8) next = 'high';
  if (next === 'high' && tokens <= high * 0.8) next = 'ok';
  return next;
};

const max = (a: ContextLevel, b: ContextLevel): ContextLevel => (rank(a) >= rank(b) ? a : b);

const min = (a: ContextLevel, b: ContextLevel): ContextLevel => (rank(a) <= rank(b) ? a : b);

const isLevel = (v: unknown): v is ContextLevel => v === 'ok' || v === 'high' || v === 'red';

export const contextLevel: {
  defaults: Thresholds;
  effective: typeof effective;
  of: typeof of;
  lowered: typeof lowered;
  rank: typeof rank;
  max: typeof max;
  min: typeof min;
  isLevel: typeof isLevel;
} = { defaults, effective, of, lowered, rank, max, min, isLevel };
