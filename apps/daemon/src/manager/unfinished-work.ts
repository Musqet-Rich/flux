import type { FluxEvent } from '@flux/protocol';
import { access } from 'node:fs/promises';

import type { EventLog } from '../create-event-log.ts';
import type { GitService } from '../create-git-service.ts';
import type { SessionRecord } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import type { PrSighting } from '../pr-known.ts';
import type { PrState } from '../pr-poller-parse.ts';
import type { PrRef } from '../pr-poller-ref.ts';
import { prPollerRef } from '../pr-poller-ref.ts';
import { prPollerSeed } from '../pr-poller-seed.ts';

// What a fresh send would leave a Builder unable to pick up again (ADR 0063 § 13.4): uncommitted
// changes in its worktree, and each PR it published that is still open. Published means a
// `pr.published` in its own log, which an archive keeps (the poller lets an archived session's PRs
// go, pr-poller.ts `prune`), so a PR it only read through `flux_pr` never counts. Open is the
// poller's latest read of it, else the last GitHub gave (pr-known.ts), else what its log was told:
// a PR with no merge or close logged counts as open. A PR GitHub says is gone is not.

export interface UnfinishedSources {
  git: Pick<GitService, 'status'>;
  log: Pick<EventLog, 'prHistory'>;
  state: (ref: PrRef) => PrState | undefined;
  known: (ref: PrRef) => PrSighting | undefined;
}

const plural = (n: number, noun: string): string => `${String(n)} ${noun}${n === 1 ? '' : 's'}`;

const exists = (path: string): Promise<boolean> =>
  access(path)
    .then(() => true)
    .catch(() => false);

// Each PR the session published, once.
const publishedIn = (events: FluxEvent[]): PrRef[] => {
  const refs = new Map<string, PrRef>();
  for (const event of events) {
    const ref = prPollerSeed.publishedRef(event);
    if (ref !== null) refs.set(prPollerRef.key(ref), ref);
  }
  return [...refs.values()];
};

const isOpen = (sources: UnfinishedSources, events: FluxEvent[], ref: PrRef): boolean => {
  const sighting = sources.known(ref);
  const state = sources.state(ref) ?? sighting?.state;
  if (state !== undefined && state !== null) return state.state === 'OPEN';
  if (sighting !== undefined && sighting.refused === undefined) return false;
  const told = prPollerSeed.one(events, ref, new Date(0).toISOString());
  return !told.merged && !told.closed;
};

const name = (ref: PrRef): string => `${prPollerRef.repoOf(ref)}#${String(ref.number)}`;

// Each cause in words, none when the Builder may be cleared. A worktree gone from disk (a deleted
// session) has nothing to check and cannot come back: refused as the unarchive would refuse it.
const causes = async (sources: UnfinishedSources, record: SessionRecord): Promise<string[]> => {
  if (!(await exists(record.worktree))) {
    throw new DaemonError('not_found', `worktree ${record.worktree} is gone`);
  }
  const files = await sources.git.status(record.worktree);
  const events = sources.log.prHistory(record.session);
  const prs = publishedIn(events).filter((ref) => isOpen(sources, events, ref));
  return [
    ...(files.length > 0 ? [`its worktree has ${plural(files.length, 'uncommitted change')}`] : []),
    ...(prs.length > 0
      ? [`it published ${plural(prs.length, 'open PR')}: ${prs.map((r) => name(r)).join(', ')}`]
      : []),
  ];
};

// One value export per file (engineering.md § Code style).
export const unfinishedWork: { causes: typeof causes; publishedIn: typeof publishedIn } = {
  causes,
  publishedIn,
};
