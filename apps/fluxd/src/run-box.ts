import { type BoxSessionsOptions, boxSessions } from './box-sessions.ts';
import { PullRequestLooks } from './pull-requests/pull-request-looks.ts';
import {
  type PullRequestWatchParts,
  watchPullRequests,
} from './pull-requests/watch-pull-requests.ts';

export type RunBoxOptions = Omit<BoxSessionsOptions, 'pullRequests'> &
  Pick<PullRequestWatchParts, 'github' | 'fault'>;

// All that a box does by itself: it runs its sessions, and watches their pull requests. Gives what
// ends it, and resolves when all of it is gone.
export const runBox = (options: RunBoxOptions): (() => Promise<void>) => {
  const looks = new PullRequestLooks();
  const { end, poke } = boxSessions({ ...options, pullRequests: looks });
  const unwatch = watchPullRequests({
    ...options,
    box: options.self,
    log: options.store,
    looks,
    poke,
    newId: () => crypto.randomUUID(),
  });
  return async () => {
    await Promise.all([end(), unwatch()]);
  };
};
