import type { PrState } from './pr-poller-parse.ts';

// Every check listed on a head was skipped: CI that runs only on a condition not met yet (a
// workflow whose jobs wait for an arming label, a path filter), which GitHub's rollup calls
// SUCCESS though nothing ran. A wait does not take it for finished (pr-wait-met.ts), the poller
// does not log it as passed (pr-poller-diff.ts), and the PR tools say so (pr-tools-text.ts).
export const prChecksSkipped = (checks: PrState['checks']): boolean =>
  checks.runs.length > 0 && checks.runs.every((run) => run.conclusion === 'SKIPPED');
