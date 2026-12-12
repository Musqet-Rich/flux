import { prArming } from './pr-arming.ts';
import { prChecksSkipped } from './pr-checks-skipped.ts';
import type { PrState } from './pr-poller-parse.ts';

// Whether a flux_pr_wait is answered (pr-control.ts), from the state when the wait began (or the
// first one read) and the state now. `ended` is a PR merged or closed while waiting on something
// else; `stuck`, for `clean`, one that cannot become clean without the agent (a conflict, a draft,
// a branch behind its base, or failed checks on the head it waits for); `moved`, for a `checks` or
// `clean` wait on a named commit, a head that moved past it; `no_checks`, for `checks`, a head
// that has shown no check at all, or only skipped ones, for `noChecksGraceMs` (from its first
// read, or the wait's start if later); null is keep waiting. A `checks` or `clean` verdict is
// taken only from a firm read (pr-control.ts): one asked for after the wait began, and not the
// first to show a new label set, whose CI may not be listed yet; nor, but for a `clean` wait's
// conflict, draft or branch behind, one a labelling holds while CI it armed has not completed
// (pr-arming.ts), and the same for `no_checks`.

export type PrUntil = 'checks' | 'review' | 'clean' | 'merged' | 'change';

// How long a head may show no check before a `checks` wait takes it for one without CI: GitHub
// lists a workflow's runs, queued, within seconds of a push, and a status within a minute or two.
const noChecksGraceMs = 3 * 60_000;

const unfinished = new Set(['PENDING', 'EXPECTED', '']);
// Merge states GitHub would merge in (`HAS_HOOKS`: clean, with pre-receive hooks), and those only
// the agent can move on: a conflict, a draft, a branch behind a base that must be up to date.
const mergeNow = new Set(['CLEAN', 'HAS_HOOKS']);
const needsAgent = new Set(['DIRTY', 'DRAFT', 'BEHIND']);

// Every check on the head has finished: none still to run, at least one ran, and not every one
// was skipped.
const finished = (checks: PrState['checks']): boolean =>
  checks.state !== null &&
  !unfinished.has(checks.state) &&
  checks.runs.length > 0 &&
  checks.runs.every((run) => run.conclusion !== null) &&
  !prChecksSkipped(checks);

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

// A rollup GitHub gave for another commit than the head (pr-poller-parse.ts) says nothing about
// the head's checks, so it is no change of them.
const unknownChecks = (s: PrState): boolean =>
  s.checks.state === 'PENDING' && s.checks.runs.length === 0;

const reshaped = (from: PrState, now: PrState): boolean =>
  shape(from) !== shape(unknownChecks(now) ? { ...now, checks: from.checks } : now);

// Waiting on a named head, the head became another commit, neither that one nor the one the wait
// began at: someone else pushed (a bot's fix-up, an update from the base), so the commit named
// will never be the head the checks run on.
// It must hold for two reads in a row: one read between two quick pushes, or from a replica
// behind, shows a head that is about to change.
const moved = (w: Look): boolean =>
  (w.until === 'checks' || w.until === 'clean') &&
  w.sha !== undefined &&
  !onHead(w.now, w.sha) &&
  w.now.headSha !== w.from.headSha &&
  w.prior?.headSha === w.now.headSha;

const open = (w: Look): boolean | 'stuck' => {
  const { until, from, now, sha } = w;
  const firm = steady(w);
  if (until === 'checks') return firm && onHead(now, sha) && finished(now.checks);
  if (until === 'review') return newReview(from, now);
  if (until === 'change') return reshaped(from, now);
  if (until === 'merged') return false;
  if (!(w.firm ?? true) || !onHead(now, sha)) return false;
  // A conflict, a draft or a branch behind needs the agent whatever CI a label armed.
  if (needsAgent.has(now.mergeStateStatus)) return 'stuck';
  if (!firm) return false;
  if (mergeNow.has(now.mergeStateStatus)) return true;
  return failed(now.checks) ? 'stuck' : false;
};

// One look at a waited-on PR: what it waits for, the state it began at, the read before this one
// (if any), the read now, and the commit it named.
export interface Look {
  until: PrUntil;
  from: PrState;
  prior?: PrState;
  now: PrState;
  sha?: string;
  // How long the head now has been watched for checks: since its first read, or since the wait
  // began if later (pr-control.ts); unknown counts as just now.
  headAgeMs?: number;
  // Whether a `checks` or `clean` verdict may stand on the read now (pr-control.ts); unknown
  // counts as firm.
  firm?: boolean;
  // When GitHub was asked for the read now, for a labelling whose workflow run has not completed
  // (pr-arming.ts); unknown, no labelling holds a verdict.
  nowMs?: number;
}

// A firm read no labelling holds: its workflow runs have completed (pr-arming.ts).
const steady = (w: Look): boolean =>
  (w.firm ?? true) && !(w.nowMs !== undefined && prArming.unanswered(w.now, w.nowMs));

// No check at all on the head waited for, or only skipped ones, for the grace: a repository
// without CI on it, or CI waiting on something nobody did (the arming label never added).
const noChecks = (w: Look): boolean =>
  w.until === 'checks' &&
  steady(w) &&
  onHead(w.now, w.sha) &&
  ((w.now.checks.state === null && w.now.checks.runs.length === 0) ||
    // A rollup still pending has a check running past the first 50 read.
    (prChecksSkipped(w.now.checks) && !unfinished.has(w.now.checks.state ?? ''))) &&
  (w.headAgeMs ?? 0) >= noChecksGraceMs;

export const prWaitMet = (w: Look): 'met' | 'ended' | 'stuck' | 'moved' | 'no_checks' | null => {
  const { until, from, now } = w;
  if (now.state !== 'OPEN') {
    // A change from an end already there when the wait began is no change.
    const changed = until === 'change' && from.state === 'OPEN';
    return changed || (until === 'merged' && now.state === 'MERGED') ? 'met' : 'ended';
  }
  if (moved(w)) return 'moved';
  if (noChecks(w)) return 'no_checks';
  const met = open(w);
  if (met === 'stuck') return met;
  return met ? 'met' : null;
};
