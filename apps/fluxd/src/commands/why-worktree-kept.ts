import type { SessionRow } from '@flux/protocol';

import type { SessionParts } from '../session/session-parts.ts';
import { settingOf } from '../session/setting-of.ts';

const isAllMerged = ({ state }: SessionRow): boolean => {
  const all = state?.pullRequests ?? [];
  return all.length > 0 && all.every((one) => one.state === 'merged');
};

// Why the worktree of a session that is settled by hand stays, before anybody has looked into it, as a
// sentence (4-session-life, 2.3). Nothing if it may go, as far as that says.
const why = ({ log }: Pick<SessionParts, 'log'>, row: SessionRow): string | undefined => {
  if (settingOf(log, { sort: 'remove-merged-worktrees' }) !== true) {
    return 'The operator has set that worktrees stay.';
  }
  if ((row.state?.pullRequests ?? []).length === 0)
    return 'It has no pull request that was merged.';
  return isAllMerged(row) ? undefined : 'Not all of its pull requests are merged.';
};

export const whyWorktreeKept = { isAllMerged, why };
