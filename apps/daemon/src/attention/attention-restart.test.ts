import { expect, test } from 'vitest';

import { createEventLog } from '../create-event-log.ts';
import { createSessionStore } from '../create-session-store.ts';
import { restartPause } from '../delivery/restart-pause.ts';
import { openDatabase } from '../open-database.ts';

// The `paused_since_restart` chip (ADR 0042 §§ 12, 17): every `chain` manager's row while the
// box-wide deliveries pause is set, below a tripped breaker's `paused`; never a captain's.

const setup = () => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq, attentionLive: () => true });
  const base = { repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' as const };
  for (const [session, chain] of [
    ['m', true],
    ['m2', true],
    ['c', false],
  ] as const) {
    const tree = chain ? { manager: true, chain: true } : { parent: 'm' };
    sessions.create({ ...base, session, title: session, worktree: `/w/${session}`, ...tree });
  }
  db.exec('UPDATE sessions SET needs_you = 0');
  return { db, sessions };
};

const chips = (sessions: ReturnType<typeof setup>['sessions']) =>
  Object.fromEntries(sessions.list().map((s) => [s.session, s.attention]));

test('managers show paused since restart while the pause is set, a tripped breaker first', () => {
  const { db, sessions } = setup();
  const pause = restartPause(db);
  expect(chips(sessions)).toEqual({ m: 'idle', m2: 'idle', c: 'idle' });
  pause.pause(new Date());
  db.exec(`UPDATE sessions SET breaker = '2026-12-05T10:00:00.000Z' WHERE session = 'm2'`);
  expect(chips(sessions)).toEqual({ m: 'paused_since_restart', m2: 'paused', c: 'idle' });
  expect(pause.lift()).toBe(true);
  expect(pause.lift()).toBe(false);
  expect(chips(sessions)).toEqual({ m: 'idle', m2: 'paused', c: 'idle' });
});
