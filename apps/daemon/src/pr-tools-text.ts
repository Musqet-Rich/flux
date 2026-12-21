import { prChecksSkipped } from './pr-checks-skipped.ts';
import type { PrAnswer, PrOutcome } from './pr-control.ts';
import type { PrState } from './pr-poller-parse.ts';

// What flux_pr reads back (pr-tools.ts): a line on how the call ended,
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

type Headline = (pr: string, at?: string, refused?: string) => string;

// The line before the state, by how the call ended; none for a plain status.
const headlines: Record<PrOutcome, Headline> = {
  known: () => '',
  stale: (pr, at) =>
    `The daemon has not read ${pr} from GitHub lately (GitHub has been failing or rate-limiting, and its poller backs off), so this is the state it read at ${at ?? 'an unknown time'}.`,
  refused: (pr, _at, why) =>
    `GitHub will not tell this login about ${pr} (${why ?? 'refused'}): it may sit behind SSO, or the token lacks a scope. The daemon keeps asking; tell the operator if it matters.`,
  pending: (pr) =>
    `The daemon's poller has not read ${pr} from GitHub yet (it polls about once a minute, less often while GitHub is failing). You are subscribed to it all the same: a review, finished checks, a conflict or a merge wakes you. Ask again in a few minutes for its full state.`,
  gone: (pr) => `GitHub says ${pr} does not exist, or this login cannot see it. It is not watched.`,
  told: (pr) => `This session was already told ${pr} merged; a merged PR is not polled again.`,
};

export const prToolsText = (answer: PrAnswer): string => {
  const state = answer.sighting?.state;
  const { at, refused } = answer.sighting ?? {};
  const pr = `${answer.repo}#${String(answer.number)}`;
  const head = headlines[answer.outcome](pr, at, refused);
  const body = state === undefined || state === null ? [] : stateBlock(state, at ?? '');
  return [...(head === '' ? [] : [head]), ...body].join('\n');
};
