// @full-writes
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { LogStore } from './log-store.ts';
import type { LogWorld, Writer } from './test/logs.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

// Which orders of a manager came to nothing, and were not told to it yet (6-director, 2).

const manager = logs.session('a', 'lead');
const builder = logs.session('b', 'builder');

let world: LogWorld;
let store: LogStore;
beforeEach(() => {
  world = logs.world();
  store = world.open();
});
afterEach(() => {
  world.close();
});

const order = (by: Writer, id: string, { from = manager, stamp = 1 } = {}): string => {
  const args = { message: { text: `secret ${id}` }, mode: 'queue' };
  const body = { id, to: builder, name: 'session.send', args, by: `session:${from}`, term: 1 };
  return by.text('command', { ...body, until: 9 }, { stamp });
};
const result = (by: Writer, id: string, state: string, stamp = 5): string =>
  by.text('command.result', { id, state, code: 'expired' }, { stamp });
const item = (by: Writer, orders: readonly string[], status = 'given', of = manager): string => {
  const named = orders.map((id) => ({ id }));
  const body = { id: 'a-wake', from: 'flux', what: 'wake', mode: 'queue', status, orders: named };
  return by.text('queue', body, { session: of, term: 1 });
};
const report = (by: Writer, id: string, session: string): string =>
  by.text('report', { id, kind: 'done', needs: 'none', status: id }, { session, term: 1 });
const notTold = (of = manager): string[] =>
  store.ordersNotTold(of).map(({ command }) => command.body.id);

test('those that were refused or failed, by when they were given', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  // Not in the order of their names.
  const ids = ['a-late', 'done', 'open', 'begun', 'early'];
  logs.give(store, ...ids.map((id, at) => order(a, id, { stamp: 9 - at })));
  logs.give(store, result(b, 'a-late', 'failed'), result(b, 'done', 'done'));
  logs.give(store, result(b, 'begun', 'started'), result(b, 'early', 'refused'));
  expect(notTold()).toEqual(['early', 'a-late']);
  expect(notTold(builder)).toEqual([]);
  expect(store.ordersNotTold(manager)[0]?.result.body.code).toBe('expired');
});

test('the first end of one is what became of it', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(store, order(a, 'x'), order(a, 'y', { stamp: 2 }));
  logs.give(store, result(b, 'x', 'done', 5), result(b, 'x', 'failed', 6));
  logs.give(store, result(b, 'y', 'started', 5), result(b, 'y', 'failed', 6));
  expect(notTold()).toEqual(['y']);
  expect(store.ordersNotTold(manager)[0]?.result.body.state).toBe('failed');
});

test('what a limited member says of an order to another is nothing', () => {
  logs.give(store, order(logs.writer('a'), 'x'), result(logs.writer('limited'), 'x', 'failed'));
  expect(notTold()).toEqual([]);
});

test('told once an item that was given names it, and not while that waits or came back', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(store, order(a, 'x'), order(a, 'y', { stamp: 2 }));
  logs.give(store, result(b, 'x', 'failed'), result(b, 'y', 'failed'));
  logs.give(store, item(a, ['x'], 'waiting'));
  expect(notTold()).toEqual(['x', 'y']);
  logs.give(store, item(a, ['x']));
  expect(notTold()).toEqual(['y']);
  logs.give(store, item(a, ['x'], 'removed'));
  expect(notTold()).toEqual(['x', 'y']);
  logs.give(store, item(a, ['x'], 'given', logs.session('a', 'boss')));
  expect(notTold()).toEqual(['x', 'y']);
});

test('also if the result, or that it was told, is here before the order', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(store, result(b, 'x', 'failed'), result(b, 'y', 'failed'), item(a, ['y']));
  expect(notTold()).toEqual([]);
  logs.give(store, order(a, 'x'), order(a, 'y', { stamp: 2 }));
  expect(notTold()).toEqual(['x']);
});

test('an order and a report of the same id are two things, and a manager reports as well', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  const reported = (): string[] =>
    [...store.reportsNotGiven(manager, [builder, manager]).all()].map(({ body }) => body.id);
  logs.give(store, ...['x', 'own'].flatMap((id) => [order(a, id), result(b, id, 'failed')]));
  logs.give(store, report(b, 'x', builder), report(a, 'own', manager));
  expect([notTold(), reported()]).toEqual([
    ['x', 'own'],
    ['own', 'x'],
  ]);
  logs.give(store, item(a, ['x']));
  expect([notTold(), reported()]).toEqual([['own'], ['own', 'x']]);
  expect(store.report('x')?.session).toBe(builder);
  // One item that names both.
  const both = { id: 'both', from: 'flux', what: 'wake', mode: 'queue', status: 'given' };
  const names = { reports: [{ id: 'own' }], orders: [{ id: 'own' }] };
  logs.give(store, a.text('queue', { ...both, ...names }, { session: manager, term: 1 }));
  expect([notTold(), reported()]).toEqual([[], ['x']]);
});

test('what is said twice counts once, and an order that another gave is not told', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  const boss = logs.session('a', 'boss');
  logs.give(store, order(a, 'x'), order(a, 'y', { from: boss, stamp: 2 }));
  logs.give(store, ...['x', 'x', 'y'].map((id) => result(b, id, 'failed')));
  // It named the order of another, and came back.
  logs.give(store, item(a, ['y']), item(a, ['y'], 'removed'));
  expect([notTold(), notTold(boss)]).toEqual([['x'], ['y']]);
  logs.give(store, report(b, 'one', builder), report(b, 'two', builder));
  const two = { id: 'two', upTo: true };
  const names = { reports: [{ id: 'two' }, two, two], orders: [{ id: 'x' }, { id: 'x' }] };
  const body = {
    id: 'twice',
    from: 'flux',
    what: 'wake',
    mode: 'queue',
    status: 'given',
    ...names,
  };
  logs.give(store, a.text('queue', body, { session: manager, term: 1 }));
  expect(notTold()).toEqual([]);
  expect(store.reportsNotGiven(manager, [builder]).count).toBe(0);
});

test.each(['done', 'failed', 'refused'])('%s before the order is here: it is not open', (state) => {
  logs.give(store, result(logs.writer('b'), 'x', state));
  const a = logs.writer('a');
  logs.give(store, order(a, 'x'), order(a, 'y'));
  expect(store.openCommands().map(({ body }) => body.id)).toEqual(['y']);
});

test('one that is damaged is left out, and the others are still found', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(store, order(a, 'x'), order(a, 'y', { stamp: 2 }), order(a, 'z', { stamp: 3 }));
  logs.give(store, ...['x', 'y', 'z'].map((id) => result(b, id, 'failed')));
  logs.edit(world.folder, `UPDATE entries SET text = '{' WHERE log = '${a.log}' AND seq = 1`);
  logs.edit(world.folder, `UPDATE entries SET text = '{' WHERE log = '${b.log}' AND seq = 2`);
  expect(notTold()).toEqual(['z']);
  expect(store.odd().damaged).toBe(2);
});

test('worked out anew it is the same, and nothing of an erased session is left', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(store, order(a, 'x'), order(a, 'y', { stamp: 2 }));
  logs.give(store, result(b, 'x', 'failed'), result(b, 'y', 'failed'), item(a, ['y']));
  const before = logs.table(world.folder, 'd_reports');
  expect(before).toHaveLength(3);
  store.close();
  store = world.open({ version: '3.0.1', now: () => 1e12 });
  expect(notTold()).toEqual(['x']);
  expect(logs.table(world.folder, 'd_reports')).toEqual(before);
  logs.give(store, b.text('session.deleted', { deleted: true }, { session: builder, time: 1 }));
  store.erase(builder);
  expect(notTold()).toEqual([]);
  expect(logs.table(world.folder, 'd_reports')).toHaveLength(1);
  expect(logs.filesWith(world.folder, 'secret')).toEqual([]);
});

test('one that was told is not told any more once the disk has damaged where it was', () => {
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  logs.give(store, order(a, 'x'), result(b, 'x', 'failed'), item(a, ['x']));
  expect(notTold()).toEqual([]);
  logs.edit(world.folder, `UPDATE entries SET text = '{' WHERE log = '${a.log}' AND seq = 2`);
  store.after(a.log, 0);
  expect(notTold()).toEqual(['x']);
});
