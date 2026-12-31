// @full-writes
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { LogStore } from './log-store.ts';
import type { LogWorld, Writer } from './test/logs.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

// Which reports a manager was not given yet (6-director, 2).

const manager = logs.session('a', 'lead');
const [one, two] = [logs.session('a', 'one'), logs.session('b', 'two')];

let world: LogWorld;
let store: LogStore;
beforeEach(() => {
  world = logs.world();
  store = world.open();
});
afterEach(() => {
  world.close();
});

interface Named {
  readonly id: string;
  readonly upTo?: boolean;
}

const report = (by: Writer, session: string, id: string, stamp?: number): string =>
  by.text(
    'report',
    { id, kind: 'done', needs: 'none', status: `secret ${id}` },
    { session, term: 1, ...(stamp !== undefined && { stamp }) },
  );
const item = (
  by: Writer,
  reports: readonly Named[],
  { id = 'a-wake', status = 'given', session = manager } = {},
): string => {
  const body = { id, from: 'flux', what: 'wake', mode: 'queue', status, reports };
  return by.text('queue', body, { session, term: 1 });
};
const waiting = (sessions: readonly string[] = [one, two], from = store): string[] => {
  const { count, all } = from.reportsNotGiven(manager, sessions);
  const ids = [...all()].map(({ body }) => body.id);
  expect(count).toBe(ids.length);
  return ids;
};

test('all of these sessions, by when they were written, and none of another', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(store, report(a, one, 'first', 1), report(b, two, 'second', 2));
  logs.give(store, report(a, one, 'third', 3), report(a, logs.session('a', 'x'), 'other', 4));
  expect(waiting()).toEqual(['first', 'second', 'third']);
  expect(waiting([two])).toEqual(['second']);
  expect(waiting([])).toEqual([]);
});

test('one that was named is given, and those before it only if it says so', () => {
  const a = logs.writer('a');
  logs.give(store, ...['1', '2', '3', '4'].map((id) => report(a, one, id)));
  logs.give(store, report(logs.writer('b'), two, 'of-another', 1));
  logs.give(store, item(a, [{ id: '2' }]));
  expect(waiting([one])).toEqual(['1', '3', '4']);
  logs.give(store, item(a, [{ id: '3', upTo: true }], { id: 'next' }));
  // Only the earlier ones of the same session.
  expect(waiting([one])).toEqual(['4']);
  expect(waiting([two])).toEqual(['of-another']);
});

test('one that waits, or that came back unread, gave nothing', () => {
  const a = logs.writer('a');
  logs.give(store, report(a, one, '1'));
  logs.give(store, item(a, [{ id: '1' }], { status: 'waiting' }));
  expect(waiting()).toEqual(['1']);
  logs.give(store, item(a, [{ id: '1' }]));
  expect(waiting()).toEqual([]);
  logs.give(store, item(a, [{ id: '1' }], { status: 'held' }));
  expect(waiting()).toEqual(['1']);
});

test('what another manager was given counts only there', () => {
  const a = logs.writer('a');
  logs.give(store, report(a, one, '1'));
  logs.give(store, item(a, [{ id: '1', upTo: true }], { session: logs.session('a', 'boss') }));
  expect(waiting()).toEqual(['1']);
});

test('one that is named before it comes is given all the same', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(store, item(a, [{ id: 'later', upTo: true }]));
  logs.give(
    store,
    report(b, two, 'earlier', 1),
    report(b, two, 'later', 2),
    report(b, two, 'z', 3),
  );
  expect(waiting()).toEqual(['z']);
});

test('one that the disk has damaged since is not among them any more', () => {
  const a = logs.writer('a');
  logs.give(store, report(a, one, '1'), report(a, one, '2'));
  expect(waiting()).toEqual(['1', '2']);
  logs.edit(world.folder, "UPDATE entries SET text = '{' WHERE seq = 1");
  store.after(a.log, 0);
  expect(waiting()).toEqual(['2']);
});

test('worked out anew it is the same, and nothing of an erased session is left', () => {
  const a = logs.writer('a');
  logs.give(store, ...['1', '2', '3'].map((id) => report(a, one, id)));
  logs.give(store, item(a, [{ id: '2', upTo: true }]));
  const before = logs.table(world.folder, 'd_reports');
  expect(before).toHaveLength(4);
  store.close();
  store = world.open({ version: '3.0.1', now: () => 1e12 });
  expect(waiting()).toEqual(['3']);
  expect(logs.table(world.folder, 'd_reports')).toEqual(before);
  logs.give(store, a.text('session.deleted', { deleted: true }, { session: one, time: 1 }));
  store.erase(one);
  expect(waiting()).toEqual([]);
  expect(logs.table(world.folder, 'd_reports')).toEqual(before.slice(-1));
  expect(logs.filesWith(world.folder, 'secret')).toEqual([]);
});
