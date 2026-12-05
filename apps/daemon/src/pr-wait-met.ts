import type { PrState } from './pr-poller-parse.ts';

// Whether a flux_pr_wait is answered (pr-control.ts), from the state when the wait began (or the
// first one read) and the state now. `ended` is a PR merged or closed while waiting on something
// else; `stuck`, for `clean`, one that cannot become clean without the agent (a conflict, a draft,
// a branch behind its base, or failed checks on the head it waits for); `moved`, for a `checks` or
// `clean` wait on a named commit, a head that moved past it; null is keep waiting.

export type PrUntil = 'checks' | 'review' | 'clean' | 'merged' | 'change';

const unfinished = new Set(['PENDING', 'EXPECTED', '']);
// Merge states GitHub would merge in (`HAS_HOOKS`: clean, with pre-receive hooks), and those only
// the agent can move on: a conflict, a draft, a branch behind a base that must be up to date.
const mergeNow = new Set(['CLEAN', 'HAS_HOOKS']);
const needsAgent = new Set(['DIRTY', 'DRAFT', 'BEHIND']);

// Every check on the head has finished: none still to run, and at least one ran.
const finished = (checks: PrState['checks']): boolean =>
  checks.state !== null &&
  !unfinished.has(checks.state) &&
  checks.runs.length > 0 &&
  checks.runs.every((run) => run.conclusion !== null);

const failed = (checks: PrState['checks']): boolean =>
  finished(checks) && checks.state !== 'SUCCESS';

// A sha the agent pushed names the head it waits on: an older head's verdict is not the answer.
const onHead = (state: PrState, sha?: string): boolean =>
  sha === undefined || state.headSha.toLowerCase().startsWith(sha.toLowerCase());

// The PR author's own COMMENTED reviews are replies in a thread, not news (as the poller tells it,
// ADR 0045 § 6).
// A pending review (the login's own draft) has no `submittedAt` and is not a review yet.
const reviewKeys = (state: PrState): Set<string> =>
  new Set(
    state.reviews
      .filter((r) => r.submittedAt !== '' && r.state !== 'PENDING')
      .filter((r) => !(r.state === 'COMMENTED' && r.author === state.author))
      .map((r) => `${r.author}@${r.submittedAt}`),
  );

const newReview = (from: PrState, now: PrState): boolean => {
  const before = reviewKeys(from);
  return [...reviewKeys(now)].some((key) => !before.has(key));
};

// What an agent would act on: mergeability is left out, as GitHub recomputes it lazily
// (`UNKNOWN` and back) without anything having happened; `clean` waits on it instead.
const shape = (s: PrState): string =>
  JSON.stringify([s.state, s.headSha, s.checks, [...reviewKeys(s)], s.reviewDecision, s.labels]);

// Waiting on a named head, the head became another commit, neither that one nor the one the wait
// began at: someone else pushed (a bot's fix-up, an update from the base), so the commit named
// will never be the head the checks run on.
const moved = (until: PrUntil, from: PrState, now: PrState, sha?: string): boolean =>
  (until === 'checks' || until === 'clean') &&
  sha !== undefined &&
  !onHead(now, sha) &&
  now.headSha !== from.headSha;

const open = (until: PrUntil, from: PrState, now: PrState, sha?: string): boolean | 'stuck' => {
  if (until === 'checks') return onHead(now, sha) && finished(now.checks);
  if (until === 'review') return newReview(from, now);
  if (until === 'change') return shape(from) !== shape(now);
  if (until === 'merged') return false;
  if (!onHead(now, sha)) return false;
  if (mergeNow.has(now.mergeStateStatus)) return true;
  return needsAgent.has(now.mergeStateStatus) || failed(now.checks) ? 'stuck' : false;
};

export const prWaitMet = (
  until: PrUntil,
  from: PrState,
  now: PrState,
  sha?: string,
): 'met' | 'ended' | 'stuck' | 'moved' | null => {
  if (now.state !== 'OPEN') {
    return until === 'change' || (until === 'merged' && now.state === 'MERGED') ? 'met' : 'ended';
  }
  if (moved(until, from, now, sha)) return 'moved';
  const met = open(until, from, now, sha);
  if (met === 'stuck') return met;
  return met ? 'met' : null;
};
