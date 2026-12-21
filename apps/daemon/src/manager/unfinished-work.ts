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
// go, pr-poller.ts `prune`), so a PR it only read through `flux_pr` never counts. A PR the poller
// watches is open as it last read it. One it does not watch (its Builder archived, or a PR older
// than the poller) may have merged unseen: done only when GitHub last said merged, closed or gone,
// or its log was told so; else unconfirmed, and the caller asks about it (`watch`) so the next poll
// reads it and a fresh send a minute later is answered. One GitHub refuses to show stays unconfirmed.
export interface UnfinishedSources {
  git: Pick<GitService, 'status'>;
  log: Pick<EventLog, 'prHistory'>;
  state: (ref: PrRef) => PrState | undefined;
  known: (ref: PrRef) => PrSighting | undefined;
  // Asks the poller to read a PR on the caller's behalf (pr-poller.ts `watch`).
  watch: (ref: PrRef) => void;
}

type Standing = 'open' | 'done' | 'unconfirmed' | 'refused';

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

const standing = (sources: UnfinishedSources, events: FluxEvent[], ref: PrRef): Standing => {
  const watched = sources.state(ref);
  if (watched !== undefined) return watched.state === 'OPEN' ? 'open' : 'done';
  const sighting = sources.known(ref);
  if (sighting?.state !== undefined && sighting.state !== null && sighting.state.state !== 'OPEN') {
    return 'done';
  }
  if (sighting?.state === null && sighting.refused === undefined) return 'done';
  const told = prPollerSeed.one(events, ref, new Date(0).toISOString());
  if (told.merged || told.closed) return 'done';
  // GitHub would not show it (SSO, say): another poll says the same, so no retry is offered.
  return sighting?.refused === undefined ? 'unconfirmed' : 'refused';
};

const name = (ref: PrRef): string => `${prPollerRef.repoOf(ref)}#${String(ref.number)}`;
const names = (refs: PrRef[]): string => refs.map((r) => name(r)).join(', ');

// Each cause in words, none when the Builder may be cleared. A worktree gone from disk with the
// session archived, not deleted, was removed with its merged work (ADR 0063 slice 32): it holds no
// file, and the revive re-creates it. Any other is refused as the unarchive would refuse it.
const files = async (sources: UnfinishedSources, record: SessionRecord) => {
  if (await exists(record.worktree)) return sources.git.status(record.worktree);
  if (record.archived && record.deleted !== true) return [];
  throw new DaemonError('not_found', `worktree ${record.worktree} is gone`);
};

const causes = async (sources: UnfinishedSources, record: SessionRecord): Promise<string[]> => {
  const changed = await files(sources, record);
  const events = sources.log.prHistory(record.session);
  const published = publishedIn(events).map((ref) => ({ ref, is: standing(sources, events, ref) }));
  const open = published.filter((p) => p.is === 'open').map((p) => p.ref);
  const unconfirmed = published.filter((p) => p.is === 'unconfirmed').map((p) => p.ref);
  const refused = published.filter((p) => p.is === 'refused').map((p) => p.ref);
  for (const ref of unconfirmed) sources.watch(ref);
  return [
    ...(changed.length > 0
      ? [`its worktree has ${plural(changed.length, 'uncommitted change')}`]
      : []),
    ...(open.length > 0 ? [`it published ${plural(open.length, 'open PR')}: ${names(open)}`] : []),
    ...(unconfirmed.length > 0
      ? [
          `it published ${plural(unconfirmed.length, 'PR')} not yet confirmed merged or closed: ${names(unconfirmed)} (being read now: send with fresh again in a minute)`,
        ]
      : []),
    ...(refused.length > 0
      ? [
          `it published ${plural(refused.length, 'PR')} GitHub will not show this box, so not confirmed merged or closed: ${names(refused)}`,
        ]
      : []),
  ];
};

// One value export per file (engineering.md § Code style).
export const unfinishedWork: { causes: typeof causes; publishedIn: typeof publishedIn } = {
  causes,
  publishedIn,
};
