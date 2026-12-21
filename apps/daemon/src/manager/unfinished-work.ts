import type { GitService } from '../create-git-service.ts';
import type { SessionRecord } from '../create-session-store.ts';
import type { PrCache } from '../pr-cache.ts';
import type { PrRef } from '../pr-poller-ref.ts';
import { prPollerRef } from '../pr-poller-ref.ts';

// What a fresh send would leave a Builder unable to pick up again (ADR 0063 § 13.4): uncommitted
// changes in its worktree, and each PR it published that is still open. A PR it only read through
// `flux_pr` (an owner with an `asked` time, pr-cache.ts) is not its own work and does not count; a
// merged or closed one has left the watch list (pr-poller-fetch.ts). One the poller has not read
// yet is judged by its baseline, so a PR just published counts as open.

export interface UnfinishedSources {
  git: Pick<GitService, 'status'>;
  prs: Pick<PrCache, 'refs' | 'owners' | 'state' | 'asked'>;
}

const plural = (n: number, noun: string): string => `${String(n)} ${noun}${n === 1 ? '' : 's'}`;

const isOpen = (prs: UnfinishedSources['prs'], ref: PrRef, session: string): boolean => {
  const state = prs.state(ref);
  if (state !== undefined) return state.state === 'OPEN';
  const baseline = prs.owners(ref).find(([owner]) => owner === session)?.[1];
  return baseline !== undefined && !baseline.merged && !baseline.closed;
};

const openPublished = (prs: UnfinishedSources['prs'], session: string): PrRef[] =>
  prs.refs().filter((ref) => prs.asked(ref, session) === null && isOpen(prs, ref, session));

const name = (ref: PrRef): string => `${prPollerRef.repoOf(ref)}#${String(ref.number)}`;

// Each cause in words, none when the Builder may be cleared.
const causes = async (sources: UnfinishedSources, record: SessionRecord): Promise<string[]> => {
  const files = await sources.git.status(record.worktree);
  const prs = openPublished(sources.prs, record.session);
  return [
    ...(files.length > 0 ? [`its worktree has ${plural(files.length, 'uncommitted change')}`] : []),
    ...(prs.length > 0
      ? [`it published ${plural(prs.length, 'open PR')}: ${prs.map((r) => name(r)).join(', ')}`]
      : []),
  ];
};

// The check bound to the daemon's git (read when it runs, as the context is built late) and the
// poller's PRs, as the manager options take it.
const of =
  (git: () => UnfinishedSources['git'], prs: UnfinishedSources['prs']) =>
  (record: SessionRecord): Promise<string[]> =>
    causes({ git: git(), prs }, record);

// One value export per file (engineering.md § Code style).
export const unfinishedWork: { causes: typeof causes; of: typeof of } = { causes, of };
