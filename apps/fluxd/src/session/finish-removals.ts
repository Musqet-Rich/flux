import { basename } from 'node:path';

import type { SessionParts } from './session-parts.ts';

// Finishes the removals of worktrees that a fluxd that is gone had begun. A folder that the log still
// gives to a session is back in its place once this returns. It goes by the name, which has the
// session and a number in it, so that the way to the data folder makes no difference.
export const finishRemovals = ({
  log,
  repos,
  trouble,
}: Pick<SessionParts, 'log' | 'repos' | 'trouble'>): void => {
  const isNamed = (folder: string): boolean =>
    log
      .values('session.state')
      .some(({ body }) => basename(body.folder ?? '') === basename(folder));
  // Without a log that can be read nothing is deleted.
  repos.finish(isNamed).catch(trouble);
};
