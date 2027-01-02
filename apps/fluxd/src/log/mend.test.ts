// @full-writes
import {
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  statSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { DamagedFileError } from './damaged-file-error.ts';
import { ForeignFileError } from './foreign-file-error.ts';
import { logFile } from './log-file.ts';
import type { Draft, LogStore } from './log-store.ts';
import type { Writer } from './test/logs.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

// A log whose file the disk has damaged (1-log, 3.5).

let world: ReturnType<typeof logs.world>;
let path = '';
let by: Writer;
let texts: string[];
const count = 200;
beforeEach(() => {
  world = logs.world();
  path = join(world.folder, 'log.db');
  by = logs.writer('a');
  texts = Array.from({ length: count }, (_, at) =>
    by.text('setting', { name: 'compact-at', value: 100_000 + at, filling: 'x'.repeat(2000) }),
  );
  const store = world.open();
  logs.give(store, ...texts);
  store.close();
});
afterEach(() => {
  world.close();
});

const pageSize = 4096;
// Writes rubbish over a page of the file, the first being 0.
const spoil = (page: number): void => {
  const at = openSync(path, 'r+');
  writeSync(at, Buffer.alloc(pageSize, 0x5a), 0, pageSize, page * pageSize);
  closeSync(at);
};
const pageOf = (sql: string): number => {
  const db = new DatabaseSync(path, { readOnly: true });
  const page = Number(Object.values(db.prepare(sql).get() ?? {})[0]);
  db.close();
  return page - 1;
};
const names = (): string[] => readdirSync(world.folder).toSorted();
const aside = (): string => `${path}.damaged-1`;
// With the side files that SQLite makes where it can still read some of it.
const allAside = (at = 1): string[] =>
  ['', '-shm', '-wal'].map((end) => `${path}.damaged-${at}${end}`);
// Only then there is a table of what limited members brought.
const bringLimited = (): void => {
  const store = world.open();
  store.take([logs.writer('limited').text('later', {})], undefined, logs.limited);
  store.close();
};
const values = (store: LogStore): number => Number(store.values('setting')[0]?.body.value);

test('one that is whole is not touched, and only what is still there is named', () => {
  const say = vi.fn<(sentence: string) => void>();
  const store = world.open({ say });
  expect(say).not.toHaveBeenCalled();
  expect(store.putAside).toEqual([]);
  expect(names()).toEqual(['log.db', 'log.db-shm', 'log.db-wal']);
  store.close();
  // Of what was put aside only this is left, and it may hold words of the chats.
  writeFileSync(`${aside()}-wal`, 'words');
  expect(world.open().putAside).toEqual([`${aside()}-wal`]);
});

test('one that cannot be read at all is put aside as it was, and the log starts empty', () => {
  spoil(0);
  const before = readFileSync(path);
  // Before the work begins, as it may take long.
  const say = vi.fn<(sentence: string) => void>(() => {
    expect(names()).not.toContain('log.db.new');
    expect(readFileSync(path).equals(before)).toBe(true);
  });
  const store = world.open({ say });
  expect(say).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('may take some minutes'));
  expect(store.putAside).toEqual([aside()]);
  expect(readFileSync(aside()).equals(before)).toBe(true);
  expect(statSync(path).mode % 0o1000).toBe(0o600);
  expect(store.held()).toEqual({});
  // As any log does: all of it comes from another box.
  logs.give(store, ...texts);
  expect(values(store)).toBe(100_000 + count - 1);
  store.close();
  // At every later start too, until somebody deletes it.
  expect(world.open().putAside).toEqual([aside()]);
});

test('only what stood on a damaged page is damaged, and all the rest stays', () => {
  spoil(Math.floor(statSync(path).size / pageSize / 2));
  const store = world.open();
  expect(store.putAside).toEqual(allAside());
  // The newest value comes after the damage.
  expect([store.last(by.log), values(store)]).toEqual([count, 100_000 + count - 1]);
  const { damaged } = store.odd();
  expect(damaged).toBeGreaterThan(0);
  expect(damaged).toBeLessThan(5);
  const whole = store.whole(by.log);
  expect(store.damaged()).toEqual([{ log: by.log, seq: whole + 1 }]);
  // From another box, as any damaged entry.
  const taken = store.take(texts);
  expect(taken.filter((one) => one === 'taken')).toHaveLength(damaged);
  expect(store.odd().damaged).toBe(0);
  expect(store.whole(by.log)).toBe(count);
});

test('if nobody has what stood there, it is counted as lost, and the rest is passed on', () => {
  spoil(Math.floor(statSync(path).size / pageSize / 2));
  const store = world.open();
  const { damaged } = store.odd();
  for (const place of Array.from({ length: damaged }, () => store.damaged()).keys()) {
    expect(store.odd().lost).toBe(place);
    for (const one of store.damaged()) store.giveUp(one);
  }
  expect(store.odd()).toEqual({ senseless: 0, damaged: 0, lost: damaged });
  expect(store.whole(by.log)).toBe(count);
});

// The first entry under another number.
const as = (seq: number): string => JSON.stringify({ ...JSON.parse(String(texts[0])), seq });
const insert = (log: string, seq: number, text: string): string =>
  `INSERT INTO entries VALUES ('${log}', ${seq}, '${text}');`;

test('no number is believed that the rows which are missing do not account for', () => {
  logs.edit(
    world.folder,
    // Two are missing, and they are 10 and 11.
    `DELETE FROM entries WHERE seq IN (10, 11);
     UPDATE entries SET text = '{' WHERE seq = 200;
     ${insert(by.log, count + 3, as(count + 3))}
     ${insert(by.log, count + 900, as(count + 900))}
     ${insert('no log', 1, '{')} ${insert(by.log, count + 2, as(count + 1))}
     ${insert(by.log, 10, as(10))}`,
  );
  spoil(pageOf("SELECT rootpage FROM sqlite_schema WHERE name = 'd_facts'"));
  const store = world.open();
  expect(store.last(by.log)).toBe(count);
  // What was damaged before is so still, also at the end.
  expect(store.odd().damaged).toBe(3);
  expect(store.whole(by.log)).toBe(9);
  expect(new Set(logs.table(world.folder, 'entries').map(({ log }) => log))).toEqual(
    new Set([by.log]),
  );
});

test('what is before the damage stays also if the page with the last entries is the damaged one', () => {
  const pages = statSync(path).size / pageSize;
  for (let page = Math.floor(pages * 0.7); page < pages; page += 1) spoil(page);
  const last = world.open().last(by.log);
  expect(last).toBeGreaterThan(10);
  expect(last).toBeLessThan(count);
});

const draft = (value: number): Draft => ({
  kind: 'setting',
  body: { name: 'compact-at', value, filling: 'x'.repeat(2000) },
});
const textsOf = (store: LogStore): string[] =>
  Object.keys(store.held()).flatMap((log) => {
    // No log here is longer than two pages.
    const start = store.after(log, 0);
    return start.concat(store.after(log, start.length));
  });

// 1-log, 3.4: as after a restore, it writes to a new log.
test.each([
  { what: 'the end', from: (pages: number) => pages - 14, isLeft: true },
  { what: 'all of it', from: () => 0, isLeft: false },
])(
  'with $what damaged, no number of its own is used again',
  ({ from, isLeft }) => {
    const mine = 60;
    const all = (store: LogStore): string[] => textsOf(store).toSorted();
    const first = world.open();
    const gone = first.append(Array.from({ length: mine }, (_, at) => draft(200_000 + at)));
    // All of them had gone out.
    const other = world.open({ file: join(world.folder, 'other.db'), box: logs.boxId('other') });
    logs.give(other, ...textsOf(first));
    first.close();

    // Twice, as the second file has even less to tell by.
    const written = [1, 2].flatMap((time) => {
      const pages = statSync(path).size / pageSize;
      for (let page = from(pages); page < pages; page += 1) spoil(page);
      const store = world.open();
      expect(store.putAside.filter((one) => /\d$/u.test(one))).toHaveLength(time);
      expect(store.last(first.log)).toBeLessThan(mine);
      expect(store.last(first.log) > 0).toBe(isLeft);
      const now = store.append([draft(300_000), draft(300_001)]);
      logs.give(other, ...now.map(({ text }) => text));
      store.close();
      return now;
    });
    const places = [...gone, ...written].map(({ log, seq }) => `${log} ${seq}`);
    expect(new Set(places).size).toBe(mine + 4);

    // It meets the other box at last.
    const last = world.open();
    last.take(textsOf(other));
    expect(all(last)).toEqual(all(other));
    expect(all(last)).toHaveLength(count + mine + 4);
    // It waits for the drive some thirty times, which a busy one makes slow.
  },
  60_000,
);

test('the list of tables is on the first page alone, or damage elsewhere would take the whole log', () => {
  bringLimited();
  // What the first page is: 13 if it holds the list itself, 5 if it only says where that is.
  const kind = (): number | undefined => readFileSync(path)[100];
  expect(kind()).toBe(13);
  spoil(Math.floor(statSync(path).size / pageSize) - 1);
  world.open().close();
  expect(existsSync(aside())).toBe(true);
  expect(kind()).toBe(13);
});

test('if only what is worked out is damaged, nothing is lost', () => {
  spoil(pageOf("SELECT rootpage FROM sqlite_schema WHERE name = 'd_facts'"));
  const store = world.open();
  expect(store.putAside).toEqual(allAside());
  expect(store.last(by.log)).toBe(count);
  expect(values(store)).toBe(100_000 + count - 1);
});

test('what was lost before is still counted, clocks are kept, and an entry with a wrong number is damaged', () => {
  logs.edit(
    world.folder,
    `INSERT INTO lost VALUES ('${by.log}', 7); INSERT INTO clocks VALUES ('${by.log}', 5000);
     UPDATE entries SET seq = 900 WHERE seq = 150`,
  );
  spoil(pageOf("SELECT rootpage FROM sqlite_schema WHERE name = 'd_facts'"));
  const store = world.open();
  expect(store.odd().lost).toBe(1);
  expect([store.last(by.log), store.whole(by.log)]).toEqual([count, 149]);
  // How far the clocks of others are off, for one that is away.
  expect(logs.table(world.folder, 'clocks')).toEqual([{ box: by.log, ahead: 5000 }]);
});

test('what limited members brought today is kept too', () => {
  bringLimited();
  const before = logs.table(world.folder, 'intake');
  expect(before).toHaveLength(1);
  spoil(pageOf("SELECT rootpage FROM sqlite_schema WHERE name = 'd_facts'"));
  expect(world.open().putAside).toEqual(allAside());
  expect(logs.table(world.folder, 'intake')).toEqual(before);
});

test('its side files go with it, and nothing put aside is ever replaced', () => {
  for (const end of ['', '-wal', '-shm']) writeFileSync(aside() + end, 'earlier');
  spoil(0);
  writeFileSync(`${path}-wal`, 'its side file');
  const store = world.open();
  // All of them may hold words of the chats.
  expect(store.putAside).toEqual([...allAside(), ...allAside(2)]);
  expect(readFileSync(`${path}.damaged-2-wal`, 'utf8')).toBe('its side file');
  expect(readFileSync(aside(), 'utf8')).toBe('earlier');
  expect(names().filter((name) => name.includes('.new'))).toEqual([]);
});

test('killed before the new file took its place, it goes on with that', () => {
  spoil(0);
  world.open().close();
  // Everything was done but the last step.
  renameSync(path, `${path}.new`);
  const store = world.open();
  expect(store.putAside).toEqual([aside()]);
  expect(store.held()).toEqual({});
  expect(names()).not.toContain('log.db.new');
});

test('killed while the new file was being made, it begins again', () => {
  const half = `${path}.new`;
  copyFileSync(path, half);
  spoil(0);
  const store = world.open();
  expect(store.held()).toEqual({});
  expect(existsSync(half)).toBe(false);
});

test('if the new file cannot be made, the damaged one stays where it is', () => {
  spoil(0);
  const before = readFileSync(path);
  mkdirSync(`${path}.new-wal`);
  expect(() => world.open()).toThrow('is a directory');
  expect(readFileSync(path).equals(before)).toBe(true);
  expect(names()).not.toContain('log.db.damaged-1');
  rmdirSync(`${path}.new-wal`);
  expect(world.open().putAside).toEqual([aside()]);
});

test('a database of something else is never put aside', () => {
  logs.edit(world.folder, 'PRAGMA application_id = 5');
  expect(() => world.open()).toThrow(ForeignFileError);
  expect(names()).toContain('log.db');
  expect(names()).not.toContain('log.db.damaged-1');
});

test('damage that is met in a step is said as such', () => {
  const file = logFile(path);
  expect(() =>
    file.inOneStep(() => {
      throw Object.assign(new TypeError('malformed'), { errcode: 11 });
    }),
  ).toThrow(DamagedFileError);
  file.db.close();
});
