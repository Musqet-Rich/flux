import { expect, test } from 'vitest';

import { createSessionStore } from './create-session-store.ts';
import { openDatabase } from './open-database.ts';

// The session meter's columns (session-meter-columns.ts), through the store that carries them.

const input = {
  session: 's1',
  title: 'Fix login',
  repo: '/repos/app',
  worktree: '/repos/app/.flux/s1',
  branch: 'flux/fix-login',
  base: 'abc123',
  harness: 'claude' as const,
};

test("the meter's span reads empty until started, counts, persists, and leaves updatedAt", () => {
  const db = openDatabase(':memory:');
  const store = createSessionStore({ db, lastSeq: () => 0, now: () => new Date(0) });
  store.create(input);
  const before = store.get('s1').updatedAt;
  expect(store.meterSpan('s1')).toEqual({ tokens: 0, since: null, from: null });
  store.addMeterTokens('s1', 3_000_000);
  store.addMeterTokens('s1', 140_000);
  expect(store.meterSpan('s1').tokens).toBe(3_140_000);
  const reopened = createSessionStore({ db, lastSeq: () => 0, now: () => new Date(60_000) });
  reopened.startMeterSpan('s1', 'clear');
  reopened.addMeterTokens('s1', 812);
  expect(reopened.meterSpan('s1')).toEqual({
    tokens: 812,
    since: new Date(60_000).toISOString(),
    from: 'clear',
  });
  expect(reopened.get('s1').updatedAt).toBe(before);
  expect(() => reopened.meterSpan('nope')).toThrow('no session nope');
  expect(() => {
    reopened.addMeterTokens('nope', 1);
  }).toThrow('no session nope');
  expect(() => {
    reopened.startMeterSpan('nope', 'compaction');
  }).toThrow('no session nope');
});
