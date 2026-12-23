import type { EventLog } from '../create-event-log.ts';
import type { GitService } from '../create-git-service.ts';
import type { PrCache } from '../pr-cache.ts';
import type { PrPoller } from '../pr-poller.ts';
import type { PrRef } from '../pr-poller-ref.ts';
import type { ManagerControlOptions } from './manager-types.ts';
import type { Recheck } from './unfinished-work.ts';
import { unfinishedWork } from './unfinished-work.ts';

// The fresh send's check (ADR 0063 § 13) as the control socket wires it, with the PR poller: it
// reads the worktree, the session's log and what the poller last read, and has the poller ask
// GitHub again before a PR refuses the send. A revive is the shared
// unarchive (session-lifecycle.ts), which watches the session's published PRs again.

export interface ReuseSources {
  git: () => Pick<GitService, 'status'>;
  log: Pick<EventLog, 'prHistory'>;
  prPoller: Pick<PrPoller, 'known' | 'watch' | 'refresh' | 'settle'> & {
    cache: Pick<PrCache, 'state'>;
  };
  // How long GitHub has to answer before the send is refused as unchecked; tests shorten it.
  recheckMs?: number;
}

const defaultRecheckMs = 10_000;

const reasonOf = (error: unknown): string => {
  const text = error instanceof Error ? error.message : String(error);
  return text.split('\n', 1)[0] ?? '';
};

// Asks GitHub about the target's PRs, for no longer than `ms`. An answer after that finds the
// target not cleared, so it is woken with the news as any poll would wake it.
const recheck = async (
  prPoller: Pick<PrPoller, 'refresh'>,
  refs: PrRef[],
  target: string,
  ms: number,
): Promise<Recheck> => {
  const failed = (why: string): Recheck => ({ unread: refs, why, wake: () => {} });
  let timer: NodeJS.Timeout | undefined;
  let late = false;
  const answer = prPoller
    .refresh(refs, target)
    .then((read): Recheck => {
      if (late) read.wake();
      return { ...read, why: 'it gave no answer' };
    })
    .catch((error: unknown) => failed(reasonOf(error)));
  const timeout = new Promise<Recheck>((resolve) => {
    timer = setTimeout(() => {
      late = true;
      resolve(failed(`no answer in ${String(ms / 1000)} s`));
    }, ms);
  });
  try {
    return await Promise.race([answer, timeout]);
  } finally {
    clearTimeout(timer);
  }
};

export const reuseOps = (
  sources: ReuseSources,
): Required<Pick<ManagerControlOptions, 'unfinished' | 'settlePrs'>> => {
  const { log, prPoller, recheckMs = defaultRecheckMs } = sources;
  return {
    settlePrs: (session) => prPoller.settle(session),
    unfinished: (target, caller, refused) =>
      unfinishedWork.causes(
        {
          git: sources.git(),
          log,
          state: (ref) => prPoller.cache.state(ref),
          known: (ref) => prPoller.known(ref),
          watch: (ref) => {
            prPoller.watch(caller, ref);
          },
          ...(refused
            ? {}
            : { recheck: (refs) => recheck(prPoller, refs, target.session, recheckMs) }),
        },
        target,
      ),
  };
};
