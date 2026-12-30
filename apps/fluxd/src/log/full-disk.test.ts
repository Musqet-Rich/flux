// @full-writes
import { execFileSync } from 'node:child_process';
import { copyFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { DiskFullError } from './disk-full-error.ts';
import type { Facts } from './facts.ts';
import { facts } from './facts.ts';
import type { LogFile } from './log-file.ts';
import { logFile } from './log-file.ts';
import type { Writer } from './test/logs.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

// A log on a disk without room (1-log, 3.5): opening it, and what has to be worked out there.

let world: ReturnType<typeof logs.world>;
let path = '';
let by: Writer;
let files: LogFile[];
// Tells `logFile` whether there is room.
let write: (probe: string) => void;
beforeEach(() => {
  world = logs.world();
  path = join(world.folder, 'log.db');
  by = logs.writer('a');
  files = [];
  write = () => {};
  const store = world.open();
  logs.give(
    store,
    ...['queue', 'steer'].map((value) => by.text('setting', { name: 'send', value })),
  );
  store.close();
});
afterEach(() => {
  for (const { db } of files) if (db.isOpen) db.close();
  world.close();
});

const noRoom = (): never => {
  throw Object.assign(new TypeError('ENOSPC'), { code: 'ENOSPC' });
};
// SQLite can then make no second side file, which is what happens on a full disk.
const fillDisk = (): void => {
  execFileSync('mkfifo', [`${path}-shm`]);
  write = noRoom;
};
const empty = (): void => {
  rmSync(`${path}-shm`);
  write = (probe) => {
    writeFileSync(probe, '');
  };
};
const open = (steps?: string[]): LogFile => {
  const file = logFile(path, steps, (probe) => {
    write(probe);
  });
  files.push(file);
  return file;
};

// Leaves the file as a kill does, with the last changes in its side file only.
const change = (statements: string): void => {
  const db = new DatabaseSync(path);
  db.exec(statements);
  for (const end of ['', '-wal']) copyFileSync(path + end, `${path}${end}-then`);
  db.close();
  for (const end of ['', '-wal']) renameSync(`${path}${end}-then`, path + end);
};
const mark = "INSERT INTO clocks VALUES ('x', 1)";
// As after an update for which what is worked out needs more room than it had.
const dropWorkedOut = (): string => {
  const all = logs.table(world.folder, 'sqlite_schema').filter(({ type }) => type === 'table');
  const names = all.map(({ name }) => String(name)).filter((name) => name.startsWith('d_'));
  const others = names.filter((name) => !['d_facts', 'd_made_by', 'd_writers'].includes(name));
  return `${others.map((name) => `DROP TABLE ${name}`).join(';')}; VACUUM`;
};
// How a stop leaves the file, and how a kill does.
const ends: [string, (statements: string) => void][] = [
  [
    'a stop',
    (statements) => {
      logs.edit(world.folder, statements);
    },
  ],
  ['a kill', change],
];

const factsOf = (file: LogFile, version: string, isFull = true): Facts => {
  const known = facts(file, logs.boxId('me'), () => isFull);
  known.bringUpToDate(version);
  return known;
};
const inForce = (known: Facts): unknown => known.inForce('setting').map(({ body }) => body);
const steer = [{ name: 'send', value: 'steer' }];
const add = (file: LogFile): void => {
  file.inOneStep(() => {
    file.sql('INSERT INTO entries VALUES (?, 1, ?)').run(`${by.log}x`, 'x'.repeat(9999));
  });
};
const entries = (file: LogFile): unknown =>
  file.db.prepare('SELECT count(*) AS n FROM entries').get()?.['n'];
const limit = ({ db }: LogFile, pages: number): void => {
  db.exec(`PRAGMA max_page_count = ${pages}`);
};
const madeBy = (schema: string, { db }: LogFile): unknown =>
  db.prepare(`SELECT version FROM ${schema}.d_made_by`).get()?.['version'];

test.each(ends)(
  'after %s it can be read, no step works, and it goes on when there is room',
  (_name, end) => {
    end(mark);
    fillDisk();
    const file = open();
    limit(file, 1);
    const known = factsOf(file, '3.0.0');
    expect(inForce(known)).toEqual(steer);
    // What SQLite sorts stays in memory, as there is no room for it either.
    expect(file.db.prepare('PRAGMA temp_store').get()).toEqual({ temp_store: 2 });
    expect(() => {
      add(file);
    }).toThrow(DiskFullError);
    expect(entries(file)).toBe(2);

    empty();
    limit(file, 100_000);
    const { db } = file;
    add(file);
    // Not two connections: either it went on with this one or it closed it.
    expect(db.isOpen).toBe(db === file.db);
    expect([entries(file), inForce(known)]).toEqual([3, steer]);
    expect(file.db.prepare('PRAGMA synchronous').get()).toEqual({ synchronous: 2 });
    file.db.close();
    expect(entries(open())).toBe(3);
  },
);

test.each(
  ends.flatMap(([name, end]) => [
    { name, end, what: 'a new version of fluxd', version: '3.0.1', isFull: true, now: steer },
    { name, end, what: 'a member of another type', version: '3.0.0', isFull: false, now: [] },
  ]),
)(
  'after $name, $what: all is worked out in memory, and in the file as soon as it can',
  ({ end, version, isFull, now }) => {
    end(dropWorkedOut());
    fillDisk();
    const file = open();
    limit(file, 1);
    const known = factsOf(file, version, isFull);
    expect(inForce(known)).toEqual(now);
    expect(madeBy('temp', file)).toBe(version);
    // A step that fails takes nothing of that away.
    expect(() => {
      add(file);
    }).toThrow(DiskFullError);
    expect([inForce(known), madeBy('temp', file)]).toEqual([now, version]);

    empty();
    limit(file, 100_000);
    add(file);
    expect(madeBy('main', file)).toBe(version);
    expect(() => madeBy('temp', file)).toThrow('no such table');
    expect(inForce(known)).toEqual(now);
    // Only once.
    file.db.exec("UPDATE d_made_by SET version = 'as it was'");
    file.inOneStep(() => null);
    expect(madeBy('main', file)).toBe('as it was');
  },
);

test.each(ends)(
  'after %s it can be read again and again, and nothing is left beside it',
  (_name, end) => {
    end(mark);
    fillDisk();
    for (let count = 0; count < 3; count += 1) {
      const file = open();
      expect(inForce(factsOf(file, '3.0.0'))).toEqual(steer);
      expect(file.db.prepare('SELECT * FROM clocks').all()).toHaveLength(1);
      file.db.close();
    }
    expect(readdirSync(world.folder)).not.toContain('log.db-room');
  },
);

test.each(ends)(
  'after %s a file that lacks a step of this fluxd is not opened there',
  (_name, end) => {
    end(mark);
    fillDisk();
    expect(() => open(['', '', ''])).toThrow(DiskFullError);
  },
);
test('if there is room to open it but not for what is worked out, that stays in memory', () => {
  logs.edit(world.folder, dropWorkedOut());
  fillDisk();
  const file = open();
  const known = factsOf(file, '3.0.1');
  empty();
  // It is opened again for this step, which then fails.
  expect(() => {
    file.inOneStep(() => {
      throw Object.assign(new TypeError('full'), { errcode: 13 });
    });
  }).toThrow(DiskFullError);
  expect(madeBy('temp', file)).toBe('3.0.1');
  expect(inForce(known)).toEqual(steer);
  add(file);
  expect(madeBy('main', file)).toBe('3.0.1');
});

test('what is worked out in memory is worked out anew if it has to be', () => {
  logs.edit(world.folder, dropWorkedOut());
  fillDisk();
  const file = open();
  factsOf(file, '3.0.1');
  expect(inForce(factsOf(file, '3.0.2'))).toEqual(steer);
  expect(madeBy('temp', file)).toBe('3.0.2');
});

test('what could not be moved out of the side file is moved with the first step that works', () => {
  change(mark);
  fillDisk();
  const file = open();
  limit(file, 100_000);
  add(file);
  expect(statSync(`${path}-wal`).size).toBe(0);
});

test('any other error while working out is passed on', () => {
  const where: string[] = [];
  expect(() => {
    open().workOut((place) => {
      where.push(place);
      throw new TypeError('no');
    });
  }).toThrow('no');
  expect(where).toEqual(['file']);
});

test('one of something else is not opened there', () => {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA application_id = 5');
  db.close();
  const before = statSync(path).mtimeMs;
  fillDisk();
  expect(() => open()).toThrow(DiskFullError);
  expect(statSync(path).mtimeMs).toBe(before);
});
