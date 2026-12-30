import type { Requests } from '@flux/protocol';

import type { PretendSessions } from './pretend-sessions.ts';

type Look = Requests['worktree.look']['result'];

const ignored = ['.env', 'node_modules/', 'reports/totals.csv'];
const stays = (why: string): Look => ({ why, ignored: [], count: 0 });

// Whether the worktree of a session may be removed, as a real box says it. The one of a session that
// was settled is still there because it has changes.
export const pretendWorktree = (sessions: PretendSessions, session: string): Look => {
  const { run, folder = null, branch = null, background } = sessions.state(session) ?? {};
  if (folder === null || branch === null) return stays('The session has no worktree.');
  if (run === 'working') return stays('The agent is at work.');
  if ((background ?? []).length > 0) return stays('Something that the agent started still runs.');
  if (sessions.waiting(session).length > 0) return stays('A message waits for the agent.');
  return sessions.row(session)[0]?.place?.place === 'settled'
    ? stays('It has changes or new files without a commit.')
    : { why: null, ignored, count: ignored.length };
};
