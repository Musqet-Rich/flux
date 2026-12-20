import type { FluxEvent, PrChanged } from '@flux/protocol';
import { eventPayloads } from '@flux/protocol';

import type { Baseline } from './pr-poller-baseline.ts';
import { prPollerBaseline } from './pr-poller-baseline.ts';
import { prPollerDiff } from './pr-poller-diff.ts';
import type { PrState } from './pr-poller-parse.ts';
import type { PrRef } from './pr-poller-ref.ts';
import { prPollerRef } from './pr-poller-ref.ts';

// Which PRs the poller watches, read from the sessions' logs (ADR 0045 § 1, § 6): the PRs each
// session published, and for each one what the session's log already says. Pure over the events
// (`prHistory`, one indexed read). Used for the watch list only on a box's first start of a
// poller (later starts read `pr_watch`), and for each PR a session publishes or asks about.

// The poller's first release was cut after this day. Of the PRs a session published before it, a
// first start takes only the newest, so a long-lived session's old PRs cost no query.
const epoch = Date.parse('2026-12-04T00:00:00Z');

export interface SeedEntry {
  session: string;
  ref: PrRef;
  baseline: Baseline;
}

interface Published {
  ref: PrRef;
  at: number;
}

const publishedRef = (event: FluxEvent): PrRef | null =>
  event.type === 'pr.published' && eventPayloads['pr.published'](event.payload)
    ? prPollerRef.fromPublished(event.payload)
    : null;

const changedOf = (event: FluxEvent): PrChanged[] =>
  event.type === 'pr.changed' && eventPayloads['pr.changed'](event.payload) ? [event.payload] : [];

const names = (key: string, payload: PrChanged): boolean => {
  const named = prPollerRef.parse(payload.repo, payload.number);
  return named !== null && prPollerRef.key(named) === key;
};

// What these events (one session's, in log order) already say about `ref`. A logged close stays
// in the baseline: a PR published again is watched again, and the first poll reads from GitHub
// whether it was reopened, so a close is told again only after a reopen. `quiet` asks for a first
// sight that tells nothing, and holds only while nothing about the PR has been told.
const baselineOf = (events: FluxEvent[], ref: PrRef, quiet: boolean): Baseline => {
  const key = prPollerRef.key(ref);
  const told = events.flatMap((event) => changedOf(event)).filter((p) => names(key, p));
  return { ...prPollerBaseline.fold(told), quiet: quiet && told.length === 0 };
};

// Each PR the session published, once, at its latest publication.
const publishedIn = (events: FluxEvent[]): Published[] => {
  const latest = new Map<string, Published>();
  for (const event of events) {
    const ref = publishedRef(event);
    if (ref !== null) latest.set(prPollerRef.key(ref), { ref, at: Date.parse(event.ts) });
  }
  return [...latest.values()];
};

// One session's PRs to watch at a first start: every PR published since the epoch, and the newest
// from before it, each recorded quietly when nothing about it is told yet, so the first deploy
// does not log the history of PRs nobody watched into every live session (and on to managers);
// none whose merge or close is already logged (a close logged before a reopen still counts).
const forSession = (session: string, events: FluxEvent[]): SeedEntry[] => {
  const published = publishedIn(events);
  const recent = published.filter((p) => p.at >= epoch);
  const older = published.filter((p) => p.at < epoch).toSorted((a, b) => b.at - a.at);
  return [...recent, ...older.slice(0, 1)]
    .map((p) => ({ session, ref: p.ref, baseline: baselineOf(events, p.ref, true) }))
    .filter((entry) => !entry.baseline.merged && !entry.baseline.closed);
};

// Every live session's, from the events of all of them (by session, then seq).
const start = (events: FluxEvent[], live: (session: string) => boolean): SeedEntry[] => {
  const bySession = Map.groupBy(events, (event) => event.session);
  return [...bySession].flatMap(([session, own]) =>
    live(session) ? forSession(session, own) : [],
  );
};

// What a session that only asked about a PR has been told, on top of its log: what it is reading
// now, the last state the poller read, so a reader is woken (ADR 0063 § 7) by what changes after
// it read, not by checks or a conflict that were already there. With none read yet, the first
// read to come may be long after the ask (a backoff, a restart), so it still tells reviews since
// the ask and the end, and takes only the verdict and a conflict as standing.
const read = (seeded: Baseline, seen: PrState | null | undefined): Baseline =>
  seen === null || seen === undefined
    ? { ...seeded, standing: true }
    : { ...prPollerDiff(seeded, seen).next, quiet: false };

export const prPollerSeed = {
  read,
  start,
  publishedRef,
  // A PR a session publishes or asks about at `since`: what its log says, never quiet. With no
  // review told yet, those submitted before `since` (to the second, as GitHub stamps them) count
  // as told: a session that publishes a PR with a history is told its checks and its end, not its
  // old reviews.
  one: (events: FluxEvent[], ref: PrRef, since: string): Baseline => {
    const base = baselineOf(events, ref, false);
    const at = `${since.slice(0, 19)}Z`;
    return base.reviewedAt === null ? { ...base, reviewedAt: at, reviewedKeys: [] } : base;
  },
};
