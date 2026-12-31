import type { PullRequest, PullRequestConflict } from '@flux/protocol';

import type { Look } from './pull-request-looks.ts';

// The conflicts that it has by this look. The same ones keep what is known of them. While GitHub does not say
// whether there are any, as after each push to the base branch, those of the same commit stand.
export const conflictNow = (
  { conflict }: Pick<PullRequest, 'conflict'>,
  { seen, details }: Pick<Look, 'seen' | 'details'>,
): PullRequestConflict | null => {
  const commit = seen.head ?? null;
  if (seen.state !== 'open' || details.isMergeable === true) return null;
  if (conflict && (conflict.commit ?? null) === commit) return conflict;
  return details.hasConflicts ? { commit, told: false } : null;
};
