import type { EventLog } from '../create-event-log.ts';
import type { GitService } from '../create-git-service.ts';
import type { SessionRecord } from '../create-session-store.ts';
import { unfinishedWork } from '../manager/unfinished-work.ts';
import type { PrCache } from '../pr-cache.ts';
import type { PrSighting } from '../pr-known.ts';
import type { PrState } from '../pr-poller-parse.ts';
import type { PrRef } from '../pr-poller-ref.ts';
import type { PrPoller } from '../pr-poller.ts';

// Whether a plain archive may take the session's worktree with it (ADR 0063 slice 32): its work
// is merged and nothing in the worktree exists only there. Merged means every PR the session
// published is merged, as the poller last read it, and there is at least one; nothing in the
// worktree means no uncommitted or untracked file, and HEAD either is a merged PR's head or has
// no commit that no remote-tracking ref or other branch holds. Anything unknown (a PR not read, a failed git
// call) answers no: the worktree stays, as it always did, and the operator can still delete it.

export interface MergedSources {
  git: Pick<GitService, 'status' | 'unpushed' | 'revParse'>;
  log: Pick<EventLog, 'prHistory'>;
  state: (ref: PrRef) => PrState | undefined;
  known: (ref: PrRef) => PrSighting | undefined;
}

const merged = (sources: MergedSources, ref: PrRef): PrState | null => {
  const read = sources.state(ref) ?? sources.known(ref)?.state ?? null;
  return read?.state === 'MERGED' ? read : null;
};

const check = async (sources: MergedSources, record: SessionRecord): Promise<boolean> => {
  const refs = unfinishedWork.publishedIn(sources.log.prHistory(record.session));
  const states = refs.map((ref) => merged(sources, ref));
  const heads = new Set<string>();
  for (const state of states) {
    if (state === null) return false;
    heads.add(state.headSha);
  }
  if (heads.size === 0) return false;
  if ((await sources.git.status(record.worktree)).length > 0) return false;
  if (heads.has(await sources.git.revParse(record.worktree, 'HEAD'))) return true;
  // The session's branch is no survivor of its own: a commit only it holds is one a later delete
  // with the branch would lose, the worktree no longer there to refuse it.
  return (await sources.git.unpushed(record.worktree, record.branch)).commits.length === 0;
};

const isMerged = async (sources: MergedSources, record: SessionRecord): Promise<boolean> => {
  try {
    return await check(sources, record);
  } catch {
    return false;
  }
};

// The check as the daemon wires it, over what the PR poller last read.
export interface MergedServices {
  git: MergedSources['git'];
  log: MergedSources['log'];
  prPoller: Pick<PrPoller, 'known'> & { cache: Pick<PrCache, 'state'> };
}

const fromServices =
  ({ git, log, prPoller }: MergedServices) =>
  (record: SessionRecord): Promise<boolean> =>
    isMerged(
      { git, log, state: (ref) => prPoller.cache.state(ref), known: (ref) => prPoller.known(ref) },
      record,
    );

// One value export per file (engineering.md § Code style).
export const mergedWorktree: { isMerged: typeof isMerged; fromServices: typeof fromServices } = {
  isMerged,
  fromServices,
};
