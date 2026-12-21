import { afterEach, expect, test, vi } from 'vitest';

import { openDatabase } from '../open-database.ts';
import { openStores } from '../open-stores.ts';
import { createHousekeeping } from './create-housekeeping.ts';

// The event log's prune (ADR 0063 slice 32): only a deleted session gone quiet past the keep
// loses its events; a live one, an archived one and a recently deleted one keep every event.

const day = 24 * 60 * 60 * 1000;
const start = Date.parse('2026-12-01T00:00:00.000Z');

afterEach(() => {
  vi.useRealTimers();
});

const setup = () => {
  const db = openDatabase(':memory:');
  const stores = openStores(db, '/r', '/tmp/flux-housekeeping/attachments');
  const log = stores.log;
  const row = { repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' as const };
  for (const s of ['live', 'archived', 'old', 'recent']) {
    stores.sessions.create({ ...row, session: s, title: s, worktree: `/r/w/${s}` });
  }
  stores.sessions.setArchived('archived', true);
  stores.sessions.setArchived('old', true, true);
  stores.sessions.setArchived('recent', true, true);
  const count = (session: string): number => log.read(session, 0).events.length;
  const housekeeping = (now: number) => createHousekeeping(db, { now: () => now });
  return { log, count, housekeeping };
};

test('a deleted session quiet past the keep loses its events, and no other does', () => {
  vi.useFakeTimers({ now: start });
  const { log, count, housekeeping } = setup();
  for (const s of ['live', 'archived', 'old', 'recent']) {
    log.append(s, { type: 'msg.user', payload: { text: 'then' } });
  }
  // Nine days on only `recent` writes again, so `old` alone is quiet past the eight-day keep.
  vi.setSystemTime(start + 9 * day);
  log.append('recent', { type: 'msg.user', payload: { text: 'now' } });
  expect(housekeeping(start + 9 * day).run()).toBe(1);
  expect(count('old')).toBe(0);
  expect(count('live')).toBe(1);
  expect(count('archived')).toBe(1);
  expect(count('recent')).toBe(2);
});

test('within the keep nothing goes', () => {
  vi.useFakeTimers({ now: start });
  const { log, count, housekeeping } = setup();
  log.append('old', { type: 'msg.user', payload: { text: 'x' } });
  expect(housekeeping(start + 7 * day).run()).toBe(0);
  expect(count('old')).toBe(1);
});

test('start runs the first pass after the delay, then daily, until stopped', () => {
  vi.useFakeTimers();
  const db = openDatabase(':memory:');
  const run = vi.spyOn(db, 'prepare');
  const housekeeping = createHousekeeping(db, { firstMs: 1000, everyMs: day });
  const statement = run.mock.results[0]?.value as { run: unknown };
  const passes = vi.spyOn(statement as { run: () => unknown }, 'run');
  housekeeping.start();
  expect(passes).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1000);
  expect(passes).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(day);
  expect(passes).toHaveBeenCalledTimes(2);
  housekeeping.stop();
  vi.advanceTimersByTime(2 * day);
  expect(passes).toHaveBeenCalledTimes(2);
});
