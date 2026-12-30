// @full-writes
import { entry } from '@flux/protocol';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { EntryRefusedError } from './entry-refused-error.ts';
import type { LogStore } from './log-store.ts';
import type { LogWorld } from './test/logs.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

const me = logs.boxId('me');
const mine = logs.session('me');
const send = (value: unknown) => ({ kind: 'setting' as const, body: { name: 'send', value } });

let world: LogWorld;
beforeEach(() => {
  world = logs.world();
});
afterEach(() => {
  world.close();
});

const stored = (): Record<string, unknown>[] => logs.table(world.folder, 'entries');

// Damages the file as a bad disk would, or fills it with what a test needs.
const inFile = (run: (db: DatabaseSync) => void): void => {
  const db = new DatabaseSync(join(world.folder, 'log.db'));
  run(db);
  db.close();
};

test('entries that belong together get the next numbers and stamps of their own', () => {
  const store = world.open();
  const [first, second] = store.append([
    send('queue'),
    { kind: 'note', session: mine, term: 1, body: { text: 'n' } },
  ]);
  expect(first).toMatchObject({ log: store.log, seq: 1, stamp: 1000, time: 1000 });
  expect(second).toMatchObject({ seq: 2, stamp: 1001, session: mine, term: 1 });
  expect(store.append([send('steer')])).toMatchObject([{ seq: 3, stamp: 1002, time: 1000 }]);
  expect(store.last(store.log)).toBe(3);
  expect(stored().map((row) => row['text'])).toContain(first?.text);
});

test('every start opens a new log', () => {
  const first = world.open();
  first.append([send('queue')]);
  first.close();
  const second = world.open();
  expect(second.log).not.toBe(first.log);
  expect(second.log.startsWith(`${me}.`)).toBe(true);
  expect(second.append([send('steer')])).toMatchObject([{ log: second.log, seq: 1 }]);
  expect(second.last(first.log)).toBe(1);
  expect(second.values('setting')).toMatchObject([{ body: { value: 'steer' } }]);
});

test('if one of them cannot be written none is, and the number is used again', () => {
  const store = world.open();
  const long = {
    kind: 'note' as const,
    session: mine,
    term: 1,
    body: { text: 'x'.repeat(262_144) },
  };
  expect(() => store.append([send('queue'), long])).toThrow(EntryRefusedError);
  expect(store.last(store.log)).toBe(0);
  expect(store.values('setting')).toEqual([]);
  expect(store.append([send('queue')])).toMatchObject([{ seq: 1, stamp: 1000 }]);
});

const refusal = (store: LogStore, body: object): unknown => {
  try {
    return store.append([{ kind: 'note', session: mine, term: 1, body }]);
  } catch (error) {
    return error instanceof EntryRefusedError ? error.refusal : error;
  }
};

test('what no box could read, or what would have no effect, is never written', () => {
  const store = world.open();
  const refusalOf = (body: object): unknown => refusal(store, body);
  let deep: object = {};
  for (let at = 0; at < 70; at += 1) deep = { deep };
  expect(refusalOf({ text: 'x'.repeat(262_144) })).toBe('too_long');
  expect(refusalOf({ text: 'x', deep })).toBe('too_deep');
  expect(refusalOf({ text: 5 })).toBe('senseless');
  // Without its session, or with one that is none.
  expect(() => store.append([{ kind: 'note', body: { text: 'x' } }])).toThrow('senseless');
  expect(() =>
    store.append([{ kind: 'note', session: 'x', term: 1, body: { text: 'x' } }]),
  ).toThrow('bad_shape');
  expect(store.last(store.log)).toBe(0);
});

test('a new version keeps the fields this box does not know, and a list is whole', () => {
  const store = world.open();
  const other = logs.writer('other');
  const theirs = {
    name: 'notifications',
    value: { idle: false, later: 1, l: [{ id: 'a', later: 2 }, { id: 'b' }] },
    beside: 3,
  };
  logs.give(store, other.text('setting', theirs));
  const [plain] = store.append([
    { kind: 'setting', body: { name: 'notifications', value: { idle: true, l: [{ id: 'a' }] } } },
  ]);
  expect(plain?.body).toEqual({
    name: 'notifications',
    value: { idle: true, later: 1, l: [{ id: 'a' }] },
    beside: 3,
  });
});

test('a writer that says what it understands keeps the items it does not', () => {
  const store = world.open();
  const old = { l: [{ id: 'a', later: 2 }, { id: 'b', sort: 'new' }, { id: 'c' }] };
  logs.give(store, logs.writer('other').text('setting', { name: 'theme', value: old }));
  const [next] = store.append([
    {
      kind: 'setting',
      body: { name: 'theme', value: { mode: 'dark', l: [{ id: 'a' }] } },
      understands: (item) => (item as { sort?: string }).sort === undefined,
    },
  ]);
  expect(next?.body).toMatchObject({
    value: {
      mode: 'dark',
      l: [
        { id: 'a', later: 2 },
        { id: 'b', sort: 'new' },
      ],
    },
  });
});

test('a version that this box does not understand is carried over too, and outdone', () => {
  const store = world.open();
  const theirs = { name: 'send', value: 'by-post', later: 1 };
  logs.give(store, logs.writer('other').text('setting', theirs, { stamp: 9_000_000 }));
  expect(store.values('setting')).toEqual([]);
  expect(store.append([send('queue')])).toMatchObject([
    { stamp: 9_000_001, body: { name: 'send', value: 'queue', later: 1 } },
  ]);
  expect(store.values('setting')).toMatchObject([{ body: { value: 'queue' } }]);
});

test('the second of two versions in one step replaces the first', () => {
  const store = world.open();
  store.append([{ kind: 'setting', body: { name: 'send', value: 'queue', a: 1 } }, send('steer')]);
  expect(store.values('setting').map(({ body }) => body)).toEqual([
    { name: 'send', value: 'steer', a: 1 },
  ]);
});

test('a box writes its own box.info afresh', () => {
  const store = world.open();
  store.append([{ kind: 'box.info', body: { version: '3.0.0', features: [], later: 1 } }]);
  const [next] = store.append([{ kind: 'box.info', body: { version: '3.0.1', features: [] } }]);
  expect(next?.body).toEqual({ version: '3.0.1', features: [] });
});

test('entries from elsewhere go in by number only, and holes count as held', () => {
  const store = world.open();
  const other = logs.writer('other');
  const [a, b, c] = ['queue', 'steer', 'queue'].map((value) =>
    other.text('setting', { name: 'send', value }),
  );
  expect(store.take([b])).toEqual(['gap']);
  expect(store.take([a, a, c])).toEqual(['taken', 'held', 'gap']);
  expect(store.last(other.log)).toBe(1);
  expect(store.take([entry.writeHole(other.log, 2), b, c])).toEqual(['taken', 'held', 'taken']);
  expect(store.last(other.log)).toBe(3);
  expect(stored()[1]?.['text']).toBe(entry.writeHole(other.log, 2));
});

test('one that no reader takes does not stop those of other logs', () => {
  const store = world.open();
  const [one, two] = [logs.writer('one'), logs.writer('two')];
  const good = two.text('setting', { name: 'send', value: 'queue' });
  expect(store.take(['{"log"', one.text('setting', {}).replace('5', '1e999'), good, 7])).toEqual([
    'bad_json',
    'bad_number',
    'taken',
    'not_text',
  ]);
  expect(store.last(two.log)).toBe(1);
});

test('nobody else can write in the log of this fluxd', () => {
  const store = world.open();
  const fake = logs.writer('me', store.log.slice(23));
  expect(fake.log).toBe(store.log);
  expect(store.take([fake.text('setting', { name: 'send', value: 'queue' })])).toEqual(['own']);
  expect(store.last(store.log)).toBe(0);
});

test('an unknown kind and unknown fields are kept to the letter', () => {
  const store = world.open();
  const log = logs.writer('other').log;
  const texts = [
    `{ "seq":1, "log":"${log}","stamp":7,"time":6,"kind":"poll.opened","later":[1.50,"\\u00e9"],"body":null}`,
    `{"body":{"value":"queue","name":"send","x":{"b":1,"a":"\\ud800"}},"kind":"setting","log":"${log}","seq":2,"time":6,"stamp":8,"z":0}`,
    `{"gone":true,"why":"later","seq":3,"log":"${log}"}`,
  ];
  logs.give(store, ...texts);
  expect(stored().map((row) => row['text'])).toEqual(texts);
  store.close();
  world.open({ version: '3.1.0' });
  expect(stored().map((row) => row['text'])).toEqual(texts);
});

test('another version of fluxd works everything out again, the same one does not', () => {
  const store = world.open();
  store.append([send('queue')]);
  store.close();
  inFile((db) => {
    db.exec('DELETE FROM d_in_force; CREATE TABLE d_from_later (x)');
  });
  const same = world.open();
  expect(same.values('setting')).toEqual([]);
  same.close();
  const next = world.open({ version: '3.0.1' });
  expect(next.values('setting')).toMatchObject([{ body: { value: 'queue' } }]);
  expect(() => logs.table(world.folder, 'd_from_later')).toThrow('no such table');
});

test('so does another build of the same version, if its tables were others', () => {
  const store = world.open();
  store.append([send('queue')]);
  store.close();
  inFile((db) => {
    db.exec('DELETE FROM d_in_force; ALTER TABLE d_reports RENAME COLUMN part TO up_to');
  });
  const next = world.open();
  expect(next.values('setting')).toMatchObject([{ body: { value: 'queue' } }]);
  expect(next.ordersNotTold(logs.session('a'))).toEqual([]);
  next.close();
  // And not again at the next start.
  inFile((db) => {
    db.exec('DELETE FROM d_in_force');
  });
  expect(world.open().values('setting')).toEqual([]);
});

test('after going back, a later one’s table for searching is thrown away whole', () => {
  world.open().close();
  inFile((db) => {
    db.exec('CREATE VIRTUAL TABLE d_search USING fts5 (text)');
  });
  world.open({ version: '2.9.9' });
  expect(logs.table(world.folder, "sqlite_schema WHERE name LIKE 'd!_search%' ESCAPE '!'")).toEqual(
    [],
  );
});

test('one damaged on the disk is left out and counted, and the rest is there', () => {
  const store = world.open();
  store.append([
    send('queue'),
    send('steer'),
    { kind: 'note', session: mine, term: 1, body: { text: 'n' } },
  ]);
  store.close();
  inFile((db) => {
    db.exec(`UPDATE entries SET text = substr(text, 1, 30) WHERE seq = 2`);
  });
  const next = world.open({ version: '3.0.1' });
  expect(next.odd()).toEqual({ senseless: 0, damaged: 1, lost: 0 });
  expect(next.values('setting')).toMatchObject([{ body: { value: 'queue' } }]);
  expect(next.last(store.log)).toBe(3);
  expect(next.page({ session: mine, seen: {} })).toMatchObject({ older: false });
});

test('one whose text is of another place is damaged', () => {
  const store = world.open();
  const [a, b] = [logs.writer('a'), logs.writer('b')];
  store.append([send('queue'), send('steer')]);
  logs.give(store, ...[a, b].map((by) => by.text('setting', { name: 'send', value: 'queue' })));
  store.close();
  inFile((db) => {
    const copy = db.prepare(
      `UPDATE entries SET text = (SELECT text FROM entries WHERE log = ? AND seq = 1)
       WHERE log = ? AND seq = ?`,
    );
    copy.run(store.log, store.log, 2);
    copy.run(a.log, b.log, 1);
  });
  expect(world.open({ version: '3.0.1' }).odd()).toEqual({ senseless: 0, damaged: 2, lost: 0 });
});

test('a file that cannot be brought up to date is closed again', () => {
  world.open().close();
  inFile((db) => {
    db.exec('ALTER TABLE entries RENAME TO gone');
  });
  expect(() => world.open({ version: '3.0.1' })).toThrow('no such table');
});
