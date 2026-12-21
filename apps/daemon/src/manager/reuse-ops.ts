import type { EventLog } from '../create-event-log.ts';
import type { GitService } from '../create-git-service.ts';
import type { PrCache } from '../pr-cache.ts';
import type { PrPoller } from '../pr-poller.ts';
import type { ManagerControlOptions } from './manager-types.ts';
import { unfinishedWork } from './unfinished-work.ts';

// The two Builder reuse ops (ADR 0063 § 13) as the control socket wires them, with the PR poller.
// A fresh send's refusal reads the worktree, the session's log and what the poller last read. A
// revive watches the PRs the session published again once it is back: the poller let them go at
// the archive (pr-poller.ts `prune`), so a revived Builder is woken by its PR again.

export interface ReuseSources {
  git: () => Pick<GitService, 'status'>;
  log: Pick<EventLog, 'prHistory'>;
  prPoller: Pick<PrPoller, 'observe' | 'known' | 'watch'> & { cache: Pick<PrCache, 'state'> };
  unarchive: (session: string) => Promise<void>;
}

export const reuseOps = (
  sources: ReuseSources,
): Required<Pick<ManagerControlOptions, 'unfinished' | 'unarchiveSession'>> => {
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
    unarchiveSession: async (session) => {
      await sources.unarchive(session);
      for (const event of log.prHistory(session)) prPoller.observe(event);
    },
  };
};
