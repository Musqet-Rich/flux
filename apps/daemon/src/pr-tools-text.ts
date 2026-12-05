import type { PrAnswer, PrOutcome, PrUntil } from './pr-control.ts';
import type { PrState } from './pr-poller-parse.ts';

// What flux_pr_status and flux_pr_wait read back (pr-tools.ts): a line on how the call ended,
// then the PR as the daemon's poller last read it, short enough to scan.

const shown = 8;

const names = (list: string[]): string =>
  list.length > shown
    ? `${list.slice(0, shown).join(', ')} and ${String(list.length - shown)} more`
    : list.join(', ');

const checksLine = (checks: PrState['checks']): string => {
  const { runs } = checks;
  if (runs.length === 0) return 'none reported yet';
  const running = runs.filter((r) => r.conclusion === null).map((r) => r.name);
  const bad = runs
    .filter(
      (r) => r.conclusion !== null && !['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(r.conclusion),
    )
    .map((r) => `${r.name} (${String(r.conclusion).toLowerCase()})`);
  const total = String(runs.length);
  const parts = [
    ...(bad.length > 0 ? [`failed: ${names(bad)}`] : []),
    ...(running.length > 0 ? [`still running: ${names(running)}`] : []),
  ];
  return parts.length === 0 ? `all ${total} passed` : `${parts.join('; ')} (of ${total})`;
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
  clean: 'GitHub would merge it now (merge state CLEAN)',
  merged: 'it merged',
  change: 'something changed',
};

// The line before the state, by how the call ended; none for a plain status.
const headlines: Record<
  PrOutcome,
  (pr: string, state?: PrState | null, until?: PrUntil) => string
> = {
  known: () => '',
  met: (_pr, _state, until) => `Done waiting: ${until === undefined ? 'answered' : waited[until]}.`,
  ended: (_pr, state) =>
    `Stopped waiting: the PR is ${state?.state === 'MERGED' ? 'merged' : 'closed'}.`,
  stuck: (_pr, state) =>
    state?.mergeStateStatus === 'DIRTY'
      ? 'Stopped waiting: it has merge conflicts, so it cannot become clean until you resolve them.'
      : 'Stopped waiting: checks failed on the head, so it cannot become clean until you fix them.',
  timeout: (_pr, _state, until) =>
    `Stopped waiting: the time ran out before ${until === undefined ? 'an answer' : waited[until]}.`,
  pending: (pr) =>
    `${pr} is watched now, but the daemon's poller has not read it from GitHub yet (it polls about once a minute, less often while GitHub is failing). Ask again in a minute or wait on it with flux_pr_wait.`,
  gone: (pr) =>
    `GitHub says ${pr} does not exist, or this login cannot see it. It is no longer watched.`,
  told: (pr) => `This session was already told ${pr} merged; a merged PR is not polled again.`,
};

export const prToolsText = (answer: PrAnswer, until?: PrUntil): string => {
  const state = answer.sighting?.state;
  const head = headlines[answer.outcome](`${answer.repo}#${String(answer.number)}`, state, until);
  const body =
    state === undefined || state === null ? [] : stateBlock(state, answer.sighting?.at ?? '');
  return [...(head === '' ? [] : [head]), ...body].join('\n');
};
