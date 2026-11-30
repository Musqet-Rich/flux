import type { ContextLevel } from '@flux/protocol';

import type { Thresholds } from './context-level.ts';
import { contextLevel } from './context-level.ts';
import type { ContextState } from './create-session-store.ts';

// The column rules of ADR 0042 § 20 that follow a compaction, pure. A compaction's size is judged
// once, at the first main-agent reading after it, less the daemon's estimate of the input that
// reading's turn was sent (never below the boundary's own figure): the 20% rule lowers the
// columns, `nudged` is raised to that size's level, and the size becomes the growth baseline.
// From the baseline, growth of 50k past a column's threshold lowers that column one level, once,
// so the next reading re-crosses it and the next write is nudged again.

const growth = 50_000;

const below = (level: ContextLevel): ContextLevel => (level === 'red' ? 'high' : 'ok');

const thresholdOf = (level: ContextLevel, t: Thresholds, window: number | null): number => {
  const effective = contextLevel.effective(t, window);
  return level === 'red' ? effective.red : effective.high;
};

// Runs before a reading is judged. A column still at a level whose re-arm is unspent is lowered
// one level when the reading is past both that level's threshold and the baseline plus 50k; the
// baseline goes once both re-arms are spent.
const grow = (
  c: ContextState,
  tokens: number,
  t: Thresholds,
  window: number | null,
): ContextState => {
  if (c.baseline === null) return c;
  const baseline = c.baseline;
  const fires = (level: ContextLevel): boolean =>
    level !== 'ok' && tokens > thresholdOf(level, t, window) && tokens > baseline + growth;
  const next = { ...c, rearm: { ...c.rearm } };
  if (next.rearm.notified && fires(next.notified)) {
    next.notified = below(next.notified);
    next.pushed = contextLevel.min(next.pushed, next.notified);
    next.rearm.notified = false;
  }
  if (next.rearm.nudged && fires(next.nudged)) {
    next.nudged = below(next.nudged);
    next.rearm.nudged = false;
  }
  return settle(next);
};

// The baseline is kept only while a re-arm is left to fire.
const settle = (c: ContextState): ContextState =>
  c.rearm.notified || c.rearm.nudged ? c : { ...c, baseline: null };

// A reading that raised `notified` spends that column's re-arm; `nudged` is never raised by one.
const spendRaised = (before: ContextState, after: ContextState): ContextState =>
  contextLevel.rank(after.notified) > contextLevel.rank(before.notified)
    ? settle({ ...after, rearm: { ...after.rearm, notified: false } })
    : after;

export interface PostCompaction {
  // The size the rules judge, and its level.
  size: number;
  level: ContextLevel;
  next: ContextState;
}

// The first reading after a successful compaction. `floor` is the boundary's own post-compaction
// figure (0 when the harness gave none), `estimate` the input the daemon sent that turn.
const postCompaction = (
  c: ContextState,
  reading: number,
  floor: number,
  estimate: number,
  t: Thresholds,
): PostCompaction => {
  const size = Math.max(floor, reading - estimate);
  const level = contextLevel.of(size, t, c.window);
  const notified = contextLevel.lowered(c.notified, size, t, c.window);
  const nudged = contextLevel.max(contextLevel.lowered(c.nudged, size, t, c.window), level);
  const next: ContextState = {
    ...c,
    notified,
    nudged,
    pushed: contextLevel.min(c.pushed, notified),
    baseline: size,
    rearm: { notified: true, nudged: true },
  };
  return { size, level, next };
};

// A nudge sequence's compaction step ended: `nudged` takes the highest level seen from the
// sequence's start to the end of that step. A failed compaction also sets the baseline at the
// size it failed at, so growth from there nudges and pushes again once.
const sequenceEnded = (c: ContextState, seen: ContextLevel, failedAt: number | null) => {
  const nudged = contextLevel.max(c.nudged, seen);
  if (failedAt === null) return { ...c, nudged };
  return {
    ...c,
    nudged,
    baseline: failedAt,
    rearm: { notified: true, nudged: true },
  };
};

export const contextRearm: {
  grow: typeof grow;
  spendRaised: typeof spendRaised;
  postCompaction: typeof postCompaction;
  sequenceEnded: typeof sequenceEnded;
} = { grow, spendRaised, postCompaction, sequenceEnded };
