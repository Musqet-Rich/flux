import type { PrChanged } from '@flux/protocol';

import { prChecksSkipped } from './pr-checks-skipped.ts';
import type { Baseline } from './pr-poller-baseline.ts';
import { prPollerBaseline } from './pr-poller-baseline.ts';
import type { PrReview, PrState } from './pr-poller-parse.ts';

// What changed on a pull request since a session's log last said (ADR 0045 § 6), as the
// `pr.changed` payloads to append, in the order they are worth reading: a new head, then the
// checks verdict on it, then each new review in the order they were submitted, then the end. A
// head first seen sets the baseline without an event; a checks verdict is logged once per head;
// a merge conflict once until GitHub calls the PR mergeable again (ADR 0063 § 7); a quiet
// baseline records the whole state and logs nothing, a standing one logs no verdict or conflict.

const failing = new Set([
  'FAILURE',
  'ERROR',
  'TIMED_OUT',
  'CANCELLED',
  'ACTION_REQUIRED',
  'STARTUP_FAILURE',
]);

// A failure is told once every check has finished, so `failedChecks` names them all. Every
// check skipped is no pass: CI waiting on a condition (an arming label) that has not run.
const verdictOf = (state: PrState): 'passed' | 'failed' | null => {
  const { checks } = state;
  if (prChecksSkipped(checks)) return null;
  if (checks.state === 'SUCCESS') return 'passed';
  const done = checks.runs.every((run) => run.conclusion !== null);
  return done && (checks.state === 'FAILURE' || checks.state === 'ERROR') ? 'failed' : null;
};

// A reply the PR's author makes in a review thread is a `COMMENTED` review of their own; the
// agent that wrote the PR is not told of its own replies.
const ownReply = (state: PrState, r: PrReview): boolean =>
  r.state === 'COMMENTED' && state.author !== '' && r.author === state.author;

export interface Step {
  changes: PrChanged[];
  next: Baseline;
}

type Change = (c: string) => PrChanged;

// The verdict told, keyed by head and by how many distinct checks ran (were not skipped): CI a
// label arms after an ungated check passed alone runs more checks on the same head, and that
// verdict is news. A re-run of the same checks, a label run that skips them all again, or the
// window of 50 listed shifting is not: the rollup lists each run's jobs, so names repeat, and only
// a count above the one told counts. A verdict folded from the log (pr-poller-baseline.ts) has no
// count and matches any.
const toldAlready = (base: Baseline, key: string, ran: number): boolean => {
  if (base.verdict === key) return true;
  if (base.verdict?.startsWith(`${key}:`) !== true) return false;
  return ran <= Number(base.verdict.slice(key.length + 1));
};

const ranCount = (state: PrState): number =>
  new Set(state.checks.runs.filter((run) => run.conclusion !== 'SKIPPED').map((run) => run.name))
    .size;

const checks = (state: PrState, base: Baseline, change: Change): Step => {
  const verdict = verdictOf(state);
  const ran = ranCount(state);
  const key = `${state.headSha}:${verdict ?? ''}`;
  if (verdict === null || toldAlready(base, key, ran)) return { changes: [], next: base };
  const next = { ...base, verdict: `${key}:${String(ran)}` };
  if (verdict === 'passed') return { changes: [change('checks_passed')], next };
  // A check run again keeps its name, so a name is listed once.
  const failedChecks = [
    ...new Set(
      state.checks.runs
        .filter((run) => run.conclusion !== null && failing.has(run.conclusion))
        .map((run) => run.name),
    ),
  ];
  return { changes: [{ ...change('checks_failed'), failedChecks }], next };
};

// Every review submitted after the newest one logged, oldest first. A pending review (the
// reviewer's own draft) has no `submittedAt` and is not a review yet.
const reviews = (state: PrState, base: Baseline, change: Change): Step => {
  const { reviewedAt, reviewedKeys } = base;
  const told = (r: PrReview): boolean =>
    reviewedAt !== null &&
    (r.submittedAt < reviewedAt ||
      (r.submittedAt === reviewedAt &&
        reviewedKeys.includes(prPollerBaseline.reviewKey(r.author))));
  const changes = state.reviews
    .filter((r) => r.submittedAt !== '' && r.state !== 'PENDING' && !ownReply(state, r) && !told(r))
    .toSorted((a, b) => a.submittedAt.localeCompare(b.submittedAt))
    .map((r) =>
      Object.assign(change('review'), {
        reviewState: r.state,
        reviewer: r.author,
        reviewedAt: r.submittedAt,
      }),
    );
  const next = changes.reduce((at, payload) => prPollerBaseline.after(at, payload), base);
  return { changes, next };
};

// GitHub's `mergeable` is UNKNOWN while it recomputes after a push, which neither tells nor
// clears a conflict; MERGEABLE clears it, so the next conflict is told again.
const conflict = (state: PrState, base: Baseline, change: Change): Step => {
  if (state.state !== 'OPEN') return { changes: [], next: base };
  if (state.mergeable === 'CONFLICTING') {
    return base.conflict
      ? { changes: [], next: base }
      : { changes: [change('conflict')], next: { ...base, conflict: true } };
  }
  return state.mergeable === 'MERGEABLE'
    ? { changes: [], next: { ...base, conflict: false } }
    : { changes: [], next: base };
};

const end = (state: PrState, base: Baseline, change: Change): Step => {
  if (state.state === 'MERGED') {
    return { changes: [change('merged')], next: { ...base, merged: true } };
  }
  const closed = state.state === 'CLOSED';
  return { changes: closed && !base.closed ? [change('closed')] : [], next: { ...base, closed } };
};

export const prPollerDiff = (base: Baseline, state: PrState): Step => {
  if (base.merged) return { changes: [], next: base };
  const { repo, number, url, headSha } = state;
  const change: Change = (c) => ({ repo, number, url, change: c, headSha });
  const moved = base.headSha !== null && base.headSha !== headSha;
  const ran = checks(state, { ...base, headSha }, change);
  const reviewed = reviews(state, ran.next, change);
  const conflicted = conflict(state, reviewed.next, change);
  const ended = end(state, conflicted.next, change);
  const standing = base.standing ? [] : null;
  const changes = [
    ...(moved ? [change('head')] : []),
    ...(standing ?? ran.changes),
    ...reviewed.changes,
    ...(standing ?? conflicted.changes),
    ...ended.changes,
  ];
  const next = { ...ended.next, standing: false, quiet: false };
  return { changes: base.quiet ? [] : changes, next };
};
