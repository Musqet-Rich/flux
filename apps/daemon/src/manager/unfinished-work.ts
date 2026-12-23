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
// or its log was told so; else unconfirmed. Neither read is trusted to refuse on alone: a poll is up to
// a minute old, longer while GitHub fails, so when only PRs stand in the way GitHub is asked about
// them first (`recheck`), and one it could not answer about refuses as unchecked, never as open. An
// unwatched PR still not known ended is watched for the caller (`watch`). One GitHub refuses to show
// stays unconfirmed.
export interface UnfinishedSources {
  git: Pick<GitService, 'status'>;
  log: Pick<EventLog, 'prHistory'>;
  state: (ref: PrRef) => PrState | undefined;
  known: (ref: PrRef) => PrSighting | undefined;
  // Asks the poller to read a PR on the caller's behalf (pr-poller.ts `watch`).
  watch: (ref: PrRef) => void;
  // Reads these PRs from GitHub now. Absent when something else already refuses the send.
  recheck?: (refs: PrRef[]) => Promise<Recheck>;
}

export interface Recheck {
  // The PRs with no answer, all of them when GitHub could not be reached, and why.
  unread: PrRef[];
  why: string;
  // Tells the Builder what the read found (pr-poller.ts `refresh`): only when it is not cleared, or
  // a merge would wake it just as its context goes.
  wake: () => void;
}

type Standing = 'open' | 'done' | 'unconfirmed' | 'refused' | 'unread';

interface Published {
  ref: PrRef;
  is: Standing;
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

// `asked`: GitHub was just asked about it, so what it said last is what it says now.
const standing = (
  sources: UnfinishedSources,
  events: FluxEvent[],
  ref: PrRef,
  asked = false,
): Standing => {
  const watched = sources.state(ref);
  const sighting = sources.known(ref);
  if (asked && sighting?.refused !== undefined) return 'refused';
  if (watched !== undefined) return watched.state === 'OPEN' ? 'open' : 'done';
  if (sighting?.state !== undefined && sighting.state !== null && sighting.state.state !== 'OPEN') {
    return 'done';
  }
  if (sighting?.state === null && sighting.refused === undefined) return 'done';
  const told = prPollerSeed.one(events, ref, new Date(0).toISOString());
  if (told.merged || told.closed) return 'done';
  if (asked && sighting !== undefined) return 'open';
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

const lastRead = (sighting: PrSighting | undefined): string =>
  sighting?.state?.state === 'OPEN' ? `last read open at ${sighting.at}` : 'never read';

// The PRs that refuse, one line per standing. `why` is why GitHub could not be asked.
const words = (sources: UnfinishedSources, published: Published[], why: string): string[] => {
  const say = (is: Standing, text: (refs: PrRef[]) => string): string[] => {
    const refs = published.filter((p) => p.is === is).map((p) => p.ref);
    return refs.length > 0 ? [`it published ${text(refs)}`] : [];
  };
  const read = (ref: PrRef): string => `${name(ref)} (${lastRead(sources.known(ref))})`;
  return [
    ...say('open', (refs) => `${plural(refs.length, 'open PR')}: ${names(refs)}`),
    ...say(
      'unconfirmed',
      (refs) => `${plural(refs.length, 'PR')} not yet confirmed merged or closed: ${names(refs)}`,
    ),
    ...say(
      'unread',
      (refs) =>
        `${plural(refs.length, 'PR')} whose state could not be checked with GitHub (${why}): ${refs.map((ref) => read(ref)).join(', ')}`,
    ),
    ...say(
      'refused',
      (refs) =>
        `${plural(refs.length, 'PR')} GitHub will not show this box, so not confirmed merged or closed: ${names(refs)}`,
    ),
  ];
};

const has = (refs: PrRef[], ref: PrRef): boolean =>
  refs.some((r) => prPollerRef.key(r) === prPollerRef.key(ref));

// Each PR's standing once GitHub has been asked about those not known ended.
const settled = (
  sources: UnfinishedSources,
  events: FluxEvent[],
  before: Published[],
  unread: PrRef[],
): Published[] =>
  before.map(({ ref, is }) => {
    if (is !== 'open' && is !== 'unconfirmed') return { ref, is };
    return { ref, is: has(unread, ref) ? 'unread' : standing(sources, events, ref, true) };
  });

const causes = async (sources: UnfinishedSources, record: SessionRecord): Promise<string[]> => {
  const changed = await files(sources, record);
  const events = sources.log.prHistory(record.session);
  const before = publishedIn(events).map((ref) => ({ ref, is: standing(sources, events, ref) }));
  const doubted = before.filter((p) => p.is === 'open' || p.is === 'unconfirmed').map((p) => p.ref);
  const checked =
    changed.length === 0 && doubted.length > 0 ? await sources.recheck?.(doubted) : undefined;
  const after = checked === undefined ? before : settled(sources, events, before, checked.unread);
  // Watched only once read, so the caller is not told a merge this check already answers for.
  for (const [i, { ref, is }] of after.entries()) {
    if (before[i]?.is === 'unconfirmed' && is !== 'done' && is !== 'refused') sources.watch(ref);
  }
  const found = [
    ...(changed.length > 0
      ? [`its worktree has ${plural(changed.length, 'uncommitted change')}`]
      : []),
    ...words(sources, after, checked?.why ?? ''),
  ];
  if (found.length > 0) checked?.wake();
  return found;
};

// One value export per file (engineering.md § Code style).
export const unfinishedWork: { causes: typeof causes; publishedIn: typeof publishedIn } = {
  causes,
  publishedIn,
};
