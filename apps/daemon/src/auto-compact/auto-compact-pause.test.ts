import { expect, test } from 'vitest';

import { createEventLog } from '../create-event-log.ts';
import { createSessionStore } from '../create-session-store.ts';
import { createSettingsStore } from '../create-settings-store.ts';
import { restartPause } from '../delivery/restart-pause.ts';
import { openDatabase } from '../open-database.ts';
import { createAutoCompact } from './create-auto-compact.ts';

// The daemon sends no compaction while § 12's deliveries pause is set (ADR 0042), as under a
// tripped breaker: the due compaction waits for the manager's next turn-starting write.

test('a chain manager’s compaction is not sendable while deliveries are paused', () => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  sessions.create({
    session: 'm',
    title: 'm',
    repo: '/r',
    worktree: '/w/m',
    branch: 'b',
    base: 'HEAD',
    harness: 'claude',
    manager: true,
    chain: true,
  });
  const settings = createSettingsStore({ db, reposDir: '/r' });
  const auto = createAutoCompact({ db, sessions, settings });
  const pause = restartPause(db);
  expect(auto.sendable('m')).toBe(true);
  pause.pause(new Date());
  expect(auto.sendable('m')).toBe(false);
  pause.lift();
  expect(auto.sendable('m')).toBe(true);
});
