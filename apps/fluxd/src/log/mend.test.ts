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
const values = (store: LogStore): number => Number(store.values('setting')[0]?.body.value);

test('one that is whole is not touched', () => {
  const say = vi.fn<(sentence: string) => void>();
  const store = world.open({ say });
  expect(say).not.toHaveBeenCalled();
  expect(store.putAside).toEqual([]);
  expect(names()).toEqual(['log.db', 'log.db-shm', 'log.db-wal']);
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

test('what can still be read stays, up to the damage and without a gap', () => {
  spoil(Math.floor(statSync(path).size / pageSize / 2));
  const store = world.open();
  expect(store.putAside).toEqual([aside()]);
  const last = store.last(by.log);
  expect(last).toBeGreaterThan(10);
  expect(last).toBeLessThan(count);
  expect(store.whole(by.log)).toBe(last);
  expect(values(store)).toBe(100_000 + last - 1);
  const taken = store.take(texts);
  expect(new Set(taken.slice(0, last))).toEqual(new Set(['held']));
  expect(new Set(taken.slice(last))).toEqual(new Set(['taken']));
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
  { what: 'the end', page: () => Math.floor(statSync(path).size / pageSize) - 20, isLeft: true },
  { what: 'all of it', page: () => 0, isLeft: false },
])(
  'with $what damaged, no number of its own is used again',
  ({ page, isLeft }) => {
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
      spoil(page());
      const store = world.open();
      expect(store.putAside).toHaveLength(time);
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

test('if only what is worked out is damaged, nothing is lost', () => {
  spoil(pageOf("SELECT rootpage FROM sqlite_schema WHERE name = 'd_facts'"));
  const store = world.open();
  expect(store.putAside).toEqual([aside()]);
  expect(store.last(by.log)).toBe(count);
  expect(values(store)).toBe(100_000 + count - 1);
});

test('what was lost before is still counted, clocks are kept, and a wrong number leaves no gap', () => {
  logs.edit(
    world.folder,
    `INSERT INTO lost VALUES ('${by.log}', 7); INSERT INTO clocks VALUES ('${by.log}', 5000);
     UPDATE entries SET seq = 900 WHERE seq = 150`,
  );
  spoil(pageOf("SELECT rootpage FROM sqlite_schema WHERE name = 'd_facts'"));
  const store = world.open();
  expect(store.odd().lost).toBe(1);
  expect(store.last(by.log)).toBe(149);
  // How far the clocks of others are off, for one that is away.
  expect(logs.table(world.folder, 'clocks')).toEqual([{ box: by.log, ahead: 5000 }]);
});

test('its side files go with it, and nothing put aside is ever replaced', () => {
  for (const end of ['', '-wal', '-shm']) writeFileSync(aside() + end, 'earlier');
  spoil(0);
  writeFileSync(`${path}-wal`, 'its side file');
  const store = world.open();
  expect(store.putAside).toEqual([aside(), `${path}.damaged-2`]);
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
  // The start that was killed may not have said so.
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
