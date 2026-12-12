import type { PrState } from './pr-poller-parse.ts';

// Whether a label may have armed CI whose checks GitHub does not show yet, so the head's checks
// and mergeability are still those from before it (pr-wait-met.ts holds a `checks` or `clean`
// verdict on such a read). A repository that arms CI by removing and re-adding a label
// (`ci-checks`) leaves the label set as it was, so only the labelling's time shows it.
//
// GitHub makes a workflow run's check suite as it queues the run, a few seconds after the
// labelling and before any job in it shows as a check; a job that waits on another shows only once
// that one ends. So a read is held while:
// 1. a run made at or after the last labelling has not completed, however long it takes; or
// 2. within `graceMs` of a labelling, fewer runs were made since the earliest such labelling than
//    there were labellings (a review label added just before the arming one starts a run of its
//    own). This takes one run per labelling: with two workflows listening for labels, or a run
//    from another trigger in that span, a labelling's run counts as made a few seconds early. A labelling no workflow listens to (a docs label, a bot's) holds a verdict for the
//    grace at most, read on the box's clock: one behind GitHub's holds it for the difference too,
//    one ahead by the grace or more not at all (the box keeps time by NTP).
// GitHub dates the labellings and suites to the second, so a run in the same second answers.

const graceMs = 3 * 60_000;

const unanswered = (state: PrState, nowMs: number): boolean => {
  const labellings = (state.labellings ?? []).map((at) => Date.parse(at));
  if (labellings.length === 0) return false;
  const runs = state.runs ?? [];
  const last = Math.max(...labellings);
  if (runs.some((run) => !run.done && Date.parse(run.at) >= last)) return true;
  const recent = labellings.filter((at) => nowMs - at < graceMs);
  if (recent.length === 0) return false;
  const since = Math.min(...recent);
  return runs.filter((run) => Date.parse(run.at) >= since).length < recent.length;
};

export const prArming: { unanswered: typeof unanswered; graceMs: number } = {
  unanswered,
  graceMs,
};
