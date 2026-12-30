import { type BoxSessionsOptions, boxSessions } from './box-sessions.ts';
import {
  type PullRequestWatchParts,
  watchPullRequests,
} from './pull-requests/watch-pull-requests.ts';

export type RunBoxOptions = BoxSessionsOptions & Pick<PullRequestWatchParts, 'github' | 'fault'>;

// All that a box does by itself: it runs its sessions, and watches their pull requests. Gives what
// ends it, and resolves when all of it is gone.
export const runBox = (options: RunBoxOptions): (() => Promise<void>) => {
  const end = boxSessions(options);
  const unwatch = watchPullRequests({ ...options, box: options.self, log: options.store });
  return async () => {
    await Promise.all([end(), unwatch()]);
  };
};
