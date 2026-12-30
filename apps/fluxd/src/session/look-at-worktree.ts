import type { Requests } from '@flux/protocol';

import { ignoredFiles } from './ignored-files.ts';
import { mayLeave } from './may-leave.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { whyWorktreeStays } from './why-worktree-stays.ts';

type Repos = Pick<SessionParts['repos'], 'leaving'>;
type Look = Requests['worktree.look']['result'];

const stays = (why: string): Look => ({ why, ignored: [], count: 0 });

// Whether the worktree of a session may go now, and what goes with it, for the person who is to say
// yes. It is looked at anew when it is removed. Never rejects.
export const lookAtWorktree = async (
  parts: Pick<SessionParts, 'box' | 'log' | 'now' | 'hasCommand'> & { readonly repos: Repos },
  log: SessionLog,
): Promise<Look> => {
  const why = whyWorktreeStays.why(parts, log);
  if (why !== undefined) return stays(why);
  const found = await mayLeave(log, parts.repos);
  return 'why' in found ? stays(found.why) : { why: null, ...ignoredFiles.first(found.ignored) };
};
