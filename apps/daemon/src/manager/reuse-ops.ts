import type { EventLog } from '../create-event-log.ts';
import type { GitService } from '../create-git-service.ts';
import type { PrCache } from '../pr-cache.ts';
import type { PrPoller } from '../pr-poller.ts';
import type { ManagerControlOptions } from './manager-types.ts';
import { unfinishedWork } from './unfinished-work.ts';

// The fresh send's check (ADR 0063 § 13) as the control socket wires it, with the PR poller: it
// reads the worktree, the session's log and what the poller last read. A revive is the shared
// unarchive (session-lifecycle.ts), which watches the session's published PRs again.

export interface ReuseSources {
  git: () => Pick<GitService, 'status'>;
  log: Pick<EventLog, 'prHistory'>;
  prPoller: Pick<PrPoller, 'known' | 'watch'> & { cache: Pick<PrCache, 'state'> };
}

export const reuseOps = (
  sources: ReuseSources,
): Required<Pick<ManagerControlOptions, 'unfinished'>> => {
  const { log, prPoller } = sources;
  return {
    unfinished: (target, caller) =>
      unfinishedWork.causes(
        {
          git: sources.git(),
          log,
          state: (ref) => prPoller.cache.state(ref),
          known: (ref) => prPoller.known(ref),
          watch: (ref) => {
            prPoller.watch(caller, ref);
          },
        },
        target,
      ),
  };
};
