// @full-writes
import { entry } from '@flux/protocol';
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { LogStore } from './log-store.ts';
import type { LogWorld, Writer } from './test/logs.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

let world: LogWorld;
let store: LogStore;
let by: Writer;
let texts: string[];
const reopen = (version: string): void => {
  store.close();
  store = world.open({ version });
};
const spoil = (seq: number, as = "'{'"): void => {
  logs.edit(world.folder, `UPDATE entries SET text = ${as} WHERE seq = ${seq}`);
};
beforeEach(() => {
  world = logs.world();
  store = world.open();
  by = logs.writer('a');
  texts = ['queue', 'steer', 'queue', 'steer'].map((value) =>
    by.text('setting', { name: 'send', value }),
  );
  logs.give(store, ...texts);
});
afterEach(() => {
  world.close();
});
const inForce = (): unknown => store.values('setting')[0]?.body.value;
const facts = (): unknown[] =>
  ['d_facts', 'd_in_force', 'd_damaged'].map((name) => logs.table(world.folder, name));

test('for copying, a log ends before the first damaged entry', () => {
  spoil(4);
  spoil(3);
  expect([store.whole(by.log), store.last(by.log)]).toEqual([4, 4]);
  // Noticed when it was to be sent.
  expect(store.after(by.log, 0)).toEqual(texts.slice(0, 2));
  expect([store.whole(by.log), store.last(by.log)]).toEqual([2, 4]);
  expect(store.held()).toEqual({ [by.log]: 2 });
  expect(store.after(by.log, 2)).toEqual([]);
  reopen('3.0.1');
  expect(store.odd()).toEqual({ senseless: 0, damaged: 2, lost: 0 });
  expect(store.held()).toEqual({ [by.log]: 2 });
});

test('one that reads well but belongs elsewhere is damaged too', () => {
  spoil(2, '(SELECT text FROM entries WHERE seq = 1)');
  expect(store.after(by.log, 0)).toEqual(texts.slice(0, 1));
  logs.edit(world.folder, `UPDATE entries SET text = replace(text, 'a___', 'b___') WHERE seq = 1`);
  expect(store.after(by.log, 0)).toEqual([]);
});

test('a good copy takes its place, and everything is as it was', () => {
  const before = facts();
  spoil(4);
  reopen('3.0.1');
  expect(inForce()).toBe('queue');
  expect(store.take(texts)).toEqual(['held', 'held', 'held', 'taken']);
  expect(inForce()).toBe('steer');
  expect(facts()).toEqual(before);
  expect(store.after(by.log, 0)).toEqual(texts);
  expect(store.take(texts)).toEqual(['held', 'held', 'held', 'held']);
});

test('a hole can take its place, and then what it said is gone', () => {
  spoil(4);
  store.after(by.log, 0);
  const hole = entry.writeHole(by.log, 4);
  expect(store.take([hole])).toEqual(['taken']);
  expect(store.after(by.log, 3)).toEqual([hole]);
  expect(inForce()).toBe('queue');
});

test('one that is not damaged is never replaced', () => {
  const other = logs.writer('a');
  expect(store.take([other.text('setting', { name: 'send', value: 'steer' })])).toEqual(['held']);
  expect(store.after(by.log, 0)).toEqual(texts);
});

test('a log whose name is damaged is not spoken of', () => {
  logs.edit(world.folder, "INSERT INTO entries VALUES ('?', 1, 'x')");
  expect(store.held()).toEqual({ [by.log]: 4 });
  reopen('3.0.1');
  expect(store.odd().damaged).toBe(1);
  expect(store.damaged()).toEqual([]);
});

test('one that is damaged while fluxd runs is met by any read, and the version before is back', () => {
  const changes: unknown[] = [];
  store.watch((change) => {
    changes.push([...change.kinds]);
  });
  spoil(4);
  expect(store.odd().damaged).toBe(0);
  expect(inForce()).toBe('queue');
  expect(store.odd()).toEqual({ senseless: 0, damaged: 1, lost: 0 });
  expect(changes).toEqual([['setting']]);
});

const compactAt = (later: number): string =>
  by.text('setting', { name: 'compact-at', value: 100_004, later });

test('a write over one takes the fields that it does not know from the version before', () => {
  logs.give(store, compactAt(1), compactAt(2));
  spoil(6);
  store.append([{ kind: 'setting', body: { name: 'compact-at', value: 100_005 } }]);
  expect(store.values('setting').map(({ body }) => body)).toContainEqual({
    name: 'compact-at',
    value: 100_005,
    later: 1,
  });
  expect(store.odd().damaged).toBe(1);
});

test('no stamp is used again after the entry that had it was damaged', () => {
  const write = (): number =>
    Number(store.append([{ kind: 'setting', body: { name: 'send', value: 'steer' } }])[0]?.stamp);
  const before = write();
  logs.edit(world.folder, `UPDATE entries SET text = '{' WHERE log = '${store.log}'`);
  store.after(store.log, 0);
  expect(write()).toBeGreaterThan(before);
});

const session = logs.session('a');
const at = { session, term: 1 };
const until = 9_000_000_000_000;
const readAll: [string, (from: LogStore) => unknown][] = [
  ['a page', (from) => from.page({ session, seen: {} })],
  ['what is newer', (from) => from.page({ session, seen: {}, newer: true })],
  ['the queue', (from) => from.queue(session)],
  ['one message in it', (from) => from.queueItem(session, 'q')],
  ['the activity', (from) => from.activity(session)],
  ['the open commands', (from) => from.openCommands()],
  ['the commands to a session', (from) => [...from.commandsTo(session)]],
  ['the newest of a kind', (from) => [...from.newest('report', session)]],
  ['a report', (from) => from.report('r')],
  ['the reports not given', (from) => [...from.reportsNotGiven('m', [session]).all()]],
  ['a command', (from) => from.command('c')],
  ['its results', (from) => from.results('c')],
  ['what to erase', (from) => from.toErase()],
];

test.each(readAll)('%s leaves a damaged entry out and counts it', (_name, look) => {
  const by2 = logs.writer('a', 'run2');
  const command = {
    id: 'c',
    to: session,
    name: 'x',
    args: {},
    by: `app:${logs.boxId('p')}`,
    until,
  };
  logs.give(
    store,
    by2.text('queue', { id: 'q', from: 'operator', status: 'waiting', mode: 'queue' }, at),
    by2.text('msg.agent', { turn: 't', text: 'x' }, at),
    by2.text('report', { id: 'r', kind: 'done', needs: 'none', status: 'x' }, at),
    by2.text('command', command),
    by2.text('command.result', { id: 'c', state: 'started' }),
    by2.text('session.deleted', { deleted: true }, { session, time: 5 }),
  );
  logs.edit(world.folder, `UPDATE entries SET text = '{' WHERE log = '${by2.log}'`);
  expect(JSON.stringify([look(store)])).not.toContain('"{"');
  expect(store.odd()).toEqual({ senseless: 0, damaged: 6, lost: 0 });
  expect(store.whole(by2.log)).toBe(0);
});
