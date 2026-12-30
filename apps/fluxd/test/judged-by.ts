import type { PullRequest, PullRequestWait } from '@flux/protocol';

import { judgeWait, type WaitEnd, type WaitMemory } from '../src/pull-requests/judge-wait.ts';
import type { Seen, SeenDetails } from '../src/pull-requests/pull-request-answer.ts';
import { detailsAs, seenAs } from './hand-github.ts';
import { openPullRequest } from './watch-world.ts';

const minute = 60_000;
export const since = 1000;
export const fine = detailsAs({ build: 'passed', lint: 'passed' });

export interface Glance {
  // In minutes after the wait began.
  readonly at: number;
  readonly seen?: Partial<Seen>;
  readonly details?: SeenDetails;
}

// How a wait ends with these looks, one after the other, and at which of them.
export const judgedBy = (
  glances: readonly Glance[],
  wait: Partial<PullRequestWait> = {},
  before: Partial<PullRequest> = {},
): [WaitEnd, number] | 'goes on' => {
  let memory: WaitMemory = { since };
  const known = openPullRequest('github.com/team/web#1', { review: null, ...before });
  for (const [place, { at, seen = {}, details = fine }] of glances.entries()) {
    const look = {
      at: since + at * minute,
      seen: seenAs({ checks: 'passed', ...seen }),
      details,
    };
    const judged = judgeWait(known, { since, ...wait }, look, memory);
    if (judged.end) return [judged.end, place];
    ({ memory } = judged);
    Object.assign(known, look.seen);
  }
  return 'goes on';
};
