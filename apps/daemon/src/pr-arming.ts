import type { PrState } from './pr-poller-parse.ts';

// Whether a label may have armed CI that GitHub has not listed yet, so the head's checks and
// mergeability are still those from before it (pr-control.ts holds a `checks` or `clean` verdict
// on such a read). A label added after the head's newest check suite was made is not yet answered
// by a workflow run: a run is a suite, made the moment GitHub queues it, before any job runs. A
// repository that arms CI by removing and re-adding a label (`ci-checks`) leaves the label set as
// it was, so only the labelling's time shows it. A labelling no run follows (a label no workflow
// listens to, a review label) holds a verdict for `graceMs` at most. GitHub's own times are
// compared with each other; only the grace reads the box's clock.

const graceMs = 3 * 60_000;

const unanswered = (state: PrState, nowMs: number): boolean => {
  if (state.labelledAt === undefined) return false;
  const labelled = Date.parse(state.labelledAt);
  if (nowMs - labelled >= graceMs) return false;
  return state.suiteAt === undefined || Date.parse(state.suiteAt) < labelled;
};

export const prArming: { unanswered: typeof unanswered; graceMs: number } = {
  unanswered,
  graceMs,
};
