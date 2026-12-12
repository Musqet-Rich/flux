import type { Ephemeral, SessionSummary } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import { createAutoCompact } from '../src/auto-compact/create-auto-compact.ts';
import type { ContextTracker } from '../src/create-context-tracker.ts';
import { createContextTracker } from '../src/create-context-tracker.ts';
import { createEventLog } from '../src/create-event-log.ts';
import type { SessionStore } from '../src/create-session-store.ts';
import { createSessionStore } from '../src/create-session-store.ts';
import type { SettingsStore } from '../src/create-settings-store.ts';
import { createSettingsStore } from '../src/create-settings-store.ts';
import { openDatabase } from '../src/open-database.ts';

// A context tracker (ADR 0042 § 20) over the real session and settings stores, with the frames it
// sends and the rises it offers the router collected (none routed); it pushes nothing (ADR 0060
// § 1). Given a database that already holds sessions `s1` and `s2`, it
// is a tracker after a daemon restart; otherwise both are created on a fresh one.

const now = new Date('2026-11-30T10:00:00.000Z');

export interface ContextTrackerHarness {
  db: DatabaseSync;
  log: ReturnType<typeof createEventLog>;
  sessions: SessionStore;
  settings: SettingsStore;
  tracker: ContextTracker;
  frames: Ephemeral[];
  // Each `routeHigh` call: session, level, tokens, and whether it was a sequence's failure.
  routed: [string, string, number, boolean][];
  // The `routed` calls that were a nudge sequence's failure.
  failures: () => [string, string, number, boolean][];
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
  if (existing === undefined) createSessions(sessions);
  const frames: Ephemeral[] = [];
  const routed: ContextTrackerHarness['routed'] = [];
  const auto = createAutoCompact({ db, sessions, settings });
  const tracker = createContextTracker({ sessions, settings, now: () => now, auto });
  tracker.connect({
    emitEphemeral: (message) => {
      frames.push(message);
    },
    routeHigh: (session, level, tokens, failed = false) => {
      routed.push([session, level, tokens, failed]);
      return false;
    },
  });
  const summary = (session: string): SessionSummary | undefined =>
    sessions.list().find((s) => s.session === session);
  const failures = () => routed.filter(([, , , failed]) => failed);
  return { db, log, sessions, settings, tracker, frames, routed, failures, summary };
};
