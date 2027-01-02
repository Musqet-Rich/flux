import { type BoxSessionsOptions, boxSessions } from './box-sessions.ts';
import { PullRequestLooks } from './pull-requests/pull-request-looks.ts';
import type { BoxUpdates } from './update/box-updates.ts';
import { openUpdates, type UpdatesOptions } from './update/open-updates.ts';
import {
  type PullRequestWatchParts,
  watchPullRequests,
} from './pull-requests/watch-pull-requests.ts';

export type RunBoxOptions = Omit<
  BoxSessionsOptions,
  'pullRequests' | 'updates' | 'isPaused' | 'cutsAt'
> &
  Pick<PullRequestWatchParts, 'github' | 'fault'> & {
    // Without it, this fluxd cannot be updated.
    readonly updating?: UpdatesOptions | undefined;
  };

export interface RunningParts {
  // Resolves when all of it is gone.
  readonly end: () => Promise<void>;
  readonly updates: BoxUpdates | undefined;
}

// All that a box does by itself: it runs its sessions, watches their pull requests, and updates fluxd.
export const runBox = ({ updating, ...options }: RunBoxOptions): RunningParts => {
  const { updates, end: endUpdates } = updating ? openUpdates(options, updating) : {};
  const looks = new PullRequestLooks();
  const { end, poke } = boxSessions({
    ...options,
    pullRequests: looks,
    updates,
    isPaused: () => updates?.isPaused === true,
    cutsAt: () => updates?.cutsAt,
  });
  const unwatch = watchPullRequests({
    ...options,
    box: options.self,
    log: options.store,
    looks,
    poke,
    newId: () => crypto.randomUUID(),
  });
  return {
    updates,
    end: async () => {
      // First, as it may wait for what the sessions do.
      await endUpdates?.();
      await Promise.all([end(), unwatch()]);
    },
  };
};
