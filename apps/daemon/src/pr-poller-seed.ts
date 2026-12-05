import type { FluxEvent, PrChanged } from '@flux/protocol';
import { eventPayloads } from '@flux/protocol';

import type { Baseline } from './pr-poller-baseline.ts';
import { prPollerBaseline } from './pr-poller-baseline.ts';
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

// What these events (one session's, in log order) already say about `ref`. A publication after a
// logged close opens the PR again (it was reopened), so its next close is told. `quiet` asks for
// a first sight that tells nothing, and holds only while nothing about the PR has been told.
const baselineOf = (events: FluxEvent[], ref: PrRef, quiet: boolean): Baseline => {
  const key = prPollerRef.key(ref);
  let told = false;
  let base = prPollerBaseline.empty();
  for (const event of events) {
    const published = publishedRef(event);
    if (published !== null && prPollerRef.key(published) === key) base.closed = false;
    for (const payload of changedOf(event).filter((p) => names(key, p))) {
      told = true;
      base = prPollerBaseline.after(base, payload);
    }
  }
  return { ...base, quiet: quiet && !told };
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
// none whose merge, or a close since its last publication, is already logged.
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

export const prPollerSeed = {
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
