// @full-writes
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { LogStore } from './log-store.ts';
import type { LogWorld, Writer } from './test/logs.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

// The newest of a kind, read a few at a time.

const session = logs.session('a', 'one');

let world: LogWorld;
let store: LogStore;
beforeEach(() => {
  world = logs.world();
  store = world.open();
});
afterEach(() => {
  world.close();
});

const report = (by: Writer, id: string, stamp: number, term = 1): string =>
  by.text('report', { id, kind: 'done', needs: 'none', status: id }, { session, term, stamp });
const newest = (from = session): string[] =>
  [...store.newest('report', from)].map(({ body }) => body.id);
const many = Array.from({ length: 200 }, (_, one) => `r${String(one)}`);

test('all of them, the newest first, however many there are', () => {
  const a = logs.writer('a');
  logs.give(store, ...many.map((id, stamp) => report(a, id, stamp + 1)));
  expect(newest()).toEqual(many.toReversed());
  expect(newest(logs.session('a', 'two'))).toEqual([]);
});

test('by term, and then by when they were written, whichever box wrote them', () => {
  const a = logs.writer('a');
  const b = logs.writer('b');
  logs.give(store, report(a, '1', 5), report(a, '3', 7), report(a, '2', 6));
  logs.give(
    store,
    a.text(
      'session.owner',
      { box: logs.boxId('b'), how: 'taken', position: { log: a.log, seq: 3 } },
      { session, term: 2, stamp: 8 },
    ),
  );
  logs.give(store, report(b, '4', 2, 2));
  expect(newest()).toEqual(['4', '3', '2', '1']);
});

test('not one that came too late to count', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  const words = (id: string, stamp: number): string =>
    a.text('msg.user', { id, from: 'operator', turn: 't', text: id }, { session, term: 1, stamp });
  const owner = { box: logs.boxId('b'), how: 'taken', position: { log: a.log, seq: 2 } };
  logs.give(store, report(a, 'in-time', 1), words('heard', 2));
  logs.give(store, report(a, 'late', 9), words('unheard', 10));
  logs.give(store, b.text('session.owner', owner, { session, term: 2, stamp: 5 }));
  expect(newest()).toEqual(['in-time']);
  expect([...store.newest('msg.user', session)].map(({ body }) => body.id)).toEqual(['heard']);
});

test('only those that are older than another entry of the session', () => {
  const a = logs.writer('a');
  logs.give(store, ...many.slice(0, 5).map((id, stamp) => report(a, id, stamp + 1)));
  const third = [...store.newest('report', session)][2];
  expect([...store.newest('report', session, third)].map(({ body }) => body.id)).toEqual([
    'r1',
    'r0',
  ]);
});

test('of a value only the version in force', () => {
  const a = logs.writer('a');
  const item = (id: string, status: string, stamp: number): string =>
    a.text('queue', { id, from: 'flux', mode: 'queue', status }, { session, term: 1, stamp });
  logs.give(store, item('x', 'waiting', 1), item('y', 'given', 2), item('x', 'given', 3));
  const found = [...store.newest('queue', session)].map(({ body }) => [body.id, body.status]);
  expect(found).toEqual([
    ['x', 'given'],
    ['y', 'given'],
  ]);
});

test('no more is read than somebody asks for', () => {
  const a = logs.writer('a');
  logs.give(store, ...many.map((id, stamp) => report(a, id, stamp + 1)));
  // The oldest is damaged, and nobody gets that far.
  logs.edit(world.folder, `UPDATE entries SET text = '{' WHERE log = '${a.log}' AND seq = 1`);
  const [first] = store.newest('report', session);
  expect(first?.body.id).toBe('r199');
  expect(store.odd().damaged).toBe(0);
  expect(newest()).toHaveLength(199);
  expect(store.odd().damaged).toBe(1);
});

test('all commands to a session are found, however many there are', () => {
  const a = logs.writer('a');
  const by = `app:${logs.boxId('p')}`;
  const command = (id: string, stamp: number): string =>
    a.text('command', { id, to: session, name: 'x', args: {}, by, until: 9 }, { stamp });
  logs.give(store, ...many.map((id, stamp) => command(id, stamp + 1)));
  // About it, and not to it.
  const about = {
    id: 'x',
    to: logs.boxId('a'),
    name: 'session.take',
    args: { session },
    by,
    until: 9,
  };
  logs.give(store, a.text('command', about, { stamp: 500 }));
  expect([...store.commandsTo(session)].map(({ body }) => body.id)).toEqual(many.toReversed());
});
