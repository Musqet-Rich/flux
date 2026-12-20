import type { PrChanged } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import { createEventLog } from '../src/create-event-log.ts';
import type { PrPoller, PrPollerOptions } from '../src/pr-poller.ts';
import { prPoller } from '../src/pr-poller.ts';
import { prWatchStore } from '../src/pr-watch-store.ts';
import type { ContextTrackerHarness } from './context-tracker-harness.ts';
import { contextTrackerHarness } from './context-tracker-harness.ts';
import type { FakeGitHub } from './fake-github.ts';
import { fakeGitHub } from './fake-github.ts';

// A PR poller (ADR 0045) over the real event log and session store (sessions `s1` and `s2`), with
// GitHub faked at the `gh` boundary and the timer replaced by a recorder: a test calls `tick`
// itself and reads the delay the poller asked for. Given the database of an earlier harness, it
// is the poller after a daemon restart.

export interface PrPollerHarness extends Pick<ContextTrackerHarness, 'db' | 'log' | 'sessions'> {
  poller: PrPoller;
  github: FakeGitHub;
  delays: number[];
  // Logs a `pr.published` in `session`'s log the way the supervisor does, and shows it to the
  // poller as the daemon's emitter would.
  publish: (session: string, repo: string, number: number) => void;
  // Logs a `pr.published` at `at` without showing it to the poller: what a restart finds.
  publishedAt: (session: string, repo: string, number: number, at: string) => void;
  // Polls scheduled and not yet cancelled.
  pending: () => number;
  // The `pr.changed` payloads in `session`'s log, oldest first.
  changes: (session: string) => unknown[];
  // The poller's clock: a test moves it forward by setting `ms`.
  clock: { ms: number };
  // What each poll handed the PR subscription (ADR 0063 § 7), per owner, in order.
  told: [string, PrChanged[]][];
}

const start = Date.parse('2026-12-04T20:00:00Z');

const publishedPayload = (repo: string, number: number) => ({
  provider: 'github',
  url: `https://github.com/${repo}/pull/${number}`,
  repo,
  identifier: String(number),
  action: 'created',
});

const publisher = (db: DatabaseSync) => (session: string, repo: string, number: number, at: Date) =>
  createEventLog({ db, now: () => at }).append(session, {
    type: 'pr.published',
    payload: publishedPayload(repo, number),
  });

// `pinned` stands in for the pending background waits (ADR 0058) the daemon wires from pr_wake.
type Pin = NonNullable<PrPollerOptions['pinned']>;
const none: Pin = () => false;

// What the poller hands out: the delays it schedules (and which are pending), and its `told`.
const recorder = () => {
  const told: [string, PrChanged[]][] = [];
  const delays: number[] = [];
  const timers = new Set<number>();
  const schedule: PrPollerOptions['schedule'] = (_run, ms) => {
    const id = delays.push(ms);
    timers.add(id);
    return () => {
      timers.delete(id);
    };
  };
  const record = (session: string, changes: PrChanged[]): void => {
    told.push([session, changes]);
  };
  return { told, record, delays, timers, schedule };
};

export const prPollerHarness = (existing?: DatabaseSync, pinned: Pin = none): PrPollerHarness => {
  const { db, log, sessions } = contextTrackerHarness(existing);
  const github = fakeGitHub();
  const clock = { ms: start };
  const now = () => new Date(clock.ms);
  const { told, record, delays, timers, schedule } = recorder();
  const poller = prPoller({
    log,
    sessions,
    store: prWatchStore(db),
    graphql: github.graphql,
    schedule,
    now,
    pinned,
    told: record,
  });
  const published = publisher(db);
  const publish = (session: string, repo: string, number: number): void => {
    poller.observe(published(session, repo, number, now()));
  };
  const publishedAt = (session: string, repo: string, number: number, at: string): void => {
    published(session, repo, number, new Date(at));
  };
  const changes = (session: string): unknown[] =>
    log
      .prHistory(session)
      .filter((event) => event.type === 'pr.changed')
      .map((event) => event.payload);
  return {
    db,
    log,
    sessions,
    poller,
    github,
    delays,
    pending: () => timers.size,
    publish,
    publishedAt,
    changes,
    clock,
    told,
  };
};
