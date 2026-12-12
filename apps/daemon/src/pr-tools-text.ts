import { prChecksSkipped } from './pr-checks-skipped.ts';
import type { PrAnswer, PrOutcome, PrUntil } from './pr-control.ts';
import type { PrState } from './pr-poller-parse.ts';

// What flux_pr_status and flux_pr_wait read back (pr-tools.ts): a line on how the call ended,
// then the PR as the daemon's poller last read it, short enough to scan.

const shown = 8;
const passing = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED']);

const names = (list: string[]): string =>
  list.length > shown
    ? `${list.slice(0, shown).join(', ')} and ${String(list.length - shown)} more`
    : list.join(', ');

// GitHub's verdict over every check (the rollup), then the names: those that failed and those
// still running, among the first 50 the poller reads.
const checksLine = (checks: PrState['checks']): string => {
  const { runs, state } = checks;
  if (state === null && runs.length === 0) return 'none reported yet';
  // A rollup for another commit than the head (pr-poller-parse.ts): the head's are not known yet.
  if (state === 'PENDING' && runs.length === 0) return 'PENDING: none listed for this head yet';
  const running = runs.filter((r) => r.conclusion === null).map((r) => r.name);
  const bad = runs
    .filter((r) => r.conclusion !== null && !passing.has(r.conclusion))
    .map((r) => `${r.name} (${String(r.conclusion).toLowerCase()})`);
  const parts = [
    ...(bad.length > 0 ? [`failed: ${names(bad)}`] : []),
    ...(running.length > 0 ? [`still running: ${names(running)}`] : []),
  ];
  // A skipped check never ran: CI on a condition (an arming label, a path) not met.
  const skipped = runs.filter((r) => r.conclusion === 'SKIPPED').length;
  const count = runs.length >= 50 ? 'of the first 50 listed' : `of ${String(runs.length)}`;
  const listed = skipped > 0 ? `${count}, ${String(skipped)} skipped` : count;
  const detail =
    parts.length === 0 ? `none failed or running ${listed}` : `${parts.join('; ')} (${listed})`;
  const verdict = state === null || state === '' ? 'none' : state;
  if (prChecksSkipped(checks))
    return `${verdict}, but every check was skipped (${count}): none ran`;
  return `${verdict}: ${detail}`;
};

const reviewsLine = (state: PrState): string => {
  const decision = state.reviewDecision ?? 'none';
  const latest = state.reviews
    .slice(-3)
    .map((r) => `${r.author || 'unknown'} ${r.state} at ${r.submittedAt}`);
  return `review decision: ${decision}${latest.length > 0 ? `; latest: ${latest.join(', ')}` : ''}`;
};

const stateBlock = (state: PrState, at: string): string[] => [
  `${state.repo}#${String(state.number)} is ${state.state}: ${state.url}`,
  `author ${state.author || 'unknown'}, branch ${state.headRef} at ${state.headSha.slice(0, 12)}`,
  `checks: ${checksLine(state.checks)}`,
  reviewsLine(state),
  `merge state: ${state.mergeStateStatus} (mergeable: ${state.mergeable})`,
  ...(state.labels.length > 0 ? [`labels: ${names(state.labels)}`] : []),
  `Read from GitHub at ${at} by the daemon's poller, which asks about every watched PR about once a minute; asking again sooner returns the same answer.`,
];

const waited: Record<PrUntil, string> = {
  checks: 'every check on the head has finished',
  review: 'a new review came in',
  clean: 'GitHub would merge it now (merge state CLEAN or HAS_HOOKS)',
  merged: 'it merged',
  change: 'something changed',
};

type Headline = (
  pr: string,
  state?: PrState | null,
  until?: PrUntil,
  at?: string,
  refused?: string,
) => string;

const stuckWhy: Record<string, string> = {
  DIRTY: 'it has merge conflicts',
  DRAFT: 'it is a draft',
  BEHIND: 'its branch is behind the base, which must be up to date to merge',
};

// The line before the state, by how the call ended; none for a plain status.
const headlines: Record<PrOutcome, Headline> = {
  known: () => '',
  stale: (pr, _state, _until, at) =>
    `The daemon has not read ${pr} from GitHub lately (GitHub has been failing or rate-limiting, and its poller backs off), so this is the state it read at ${at ?? 'an unknown time'}.`,
  refused: (pr, _state, _until, _at, why) =>
    `GitHub will not tell this login about ${pr} (${why ?? 'refused'}): it may sit behind SSO, or the token lacks a scope. The daemon keeps asking; tell the operator if it matters.`,
  met: (_pr, _state, until) => `Done waiting: ${until === undefined ? 'answered' : waited[until]}.`,
  ended: (_pr, state) =>
    `Stopped waiting: the PR is ${state?.state === 'MERGED' ? 'merged' : 'closed'}.`,
  stuck: (_pr, state) =>
    `Stopped waiting: it cannot become clean until you act: ${stuckWhy[state?.mergeStateStatus ?? ''] ?? 'checks failed on the head'}.`,
  timeout: (_pr, _state, until) =>
    `Stopped waiting: the time ran out before ${until === undefined ? 'an answer' : waited[until]}.`,
  pending: (pr) =>
    `The daemon's poller has not read ${pr} from GitHub yet (it polls about once a minute, less often while GitHub is failing). Ask again in a minute or wait on it with flux_pr_wait.`,
  moved: (_pr, state) =>
    `Stopped waiting: the head moved to ${state?.headSha.slice(0, 12) ?? 'another commit'}, not the commit you named, so its checks will never run on yours. Wait again on the new head if it is yours to wait on.`,
  unwatched: (pr) =>
    `Stopped waiting: ${pr} is no longer watched (the sessions that owned it were archived, or stopped watching it: asked about over a day ago, or dropped past the cap on PRs one session asks about), so it will not be read again. This is the last state read; asking about it again watches it again.`,
  no_checks: (_pr, state, _until, at) =>
    state !== undefined && state !== null && prChecksSkipped(state.checks)
      ? `Stopped waiting: every check on head ${state.headSha.slice(0, 12)} was skipped for three minutes of waiting on it (last read ${at ?? 'at an unknown time'}), so none ran. If its CI waits on something (a label that arms it, a path it watches), that has not happened; nothing else will start it.`
      : `Stopped waiting: no check has been reported on head ${state?.headSha.slice(0, 12) ?? 'unknown'} in three minutes of waiting on it (last read ${at ?? 'at an unknown time'}), so no CI runs on this head (or none that reports to GitHub). There is nothing to wait for; if you expected CI, check its triggers.`,
  gone: (pr) => `GitHub says ${pr} does not exist, or this login cannot see it. It is not watched.`,
  told: (pr) => `This session was already told ${pr} merged; a merged PR is not polled again.`,
};

export const prToolsText = (answer: PrAnswer, until?: PrUntil): string => {
  const state = answer.sighting?.state;
  const { at, refused } = answer.sighting ?? {};
  const pr = `${answer.repo}#${String(answer.number)}`;
  const head = headlines[answer.outcome](pr, state, until, at, refused);
  const body = state === undefined || state === null ? [] : stateBlock(state, at ?? '');
  return [...(head === '' ? [] : [head]), ...body].join('\n');
};
