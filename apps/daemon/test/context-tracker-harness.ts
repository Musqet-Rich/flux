import type { Ephemeral, SessionSummary } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import { createAutoCompact } from '../src/auto-compact/create-auto-compact.ts';
import type { ContextTracker } from '../src/create-context-tracker.ts';
import { createContextTracker } from '../src/create-context-tracker.ts';
import { createEventLog } from '../src/create-event-log.ts';
import type { PushMessage } from '../src/create-notifier.ts';
import type { SessionStore } from '../src/create-session-store.ts';
import { createSessionStore } from '../src/create-session-store.ts';
import type { SettingsStore } from '../src/create-settings-store.ts';
import { createSettingsStore } from '../src/create-settings-store.ts';
import { openDatabase } from '../src/open-database.ts';

// A context tracker (ADR 0042 § 20) over the real session and settings stores, with the frames
// and pushes it sends collected. Given a database that already holds sessions `s1` and `s2`, it
// is a tracker after a daemon restart; otherwise both are created on a fresh one.

const now = new Date('2026-11-30T10:00:00.000Z');

export interface ContextTrackerHarness {
  db: DatabaseSync;
  log: ReturnType<typeof createEventLog>;
  sessions: SessionStore;
  settings: SettingsStore;
  tracker: ContextTracker;
  frames: Ephemeral[];
  pushes: PushMessage[];
  summary: (session: string) => SessionSummary | undefined;
}

const createSessions = (sessions: SessionStore): void => {
  for (const session of ['s1', 's2']) {
    sessions.create({
      session,
      title: session,
      repo: '/r',
      worktree: `/w/${session}`,
      branch: 'b',
      base: 'HEAD',
      harness: 'claude',
    });
  }
};

export const contextTrackerHarness = (existing?: DatabaseSync): ContextTrackerHarness => {
  const db = existing ?? openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const settings = createSettingsStore({ db, reposDir: '/r' });
  // The rules here predate ADR 0060's progress defaults, so progress pushes are on.
  settings.set({ notifyOnIdle: true, notifyOnDone: true });
  if (existing === undefined) createSessions(sessions);
  const frames: Ephemeral[] = [];
  const pushes: PushMessage[] = [];
  const auto = createAutoCompact({ db, sessions, settings });
  const tracker = createContextTracker({ sessions, settings, now: () => now, auto });
  tracker.connect({
    emitEphemeral: (message) => {
      frames.push(message);
    },
    push: (message) => {
      pushes.push(message);
      return Promise.resolve();
    },
  });
  const summary = (session: string): SessionSummary | undefined =>
    sessions.list().find((s) => s.session === session);
  return { db, log, sessions, settings, tracker, frames, pushes, summary };
};
