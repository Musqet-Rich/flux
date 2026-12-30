// @full-writes
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { DiskFullError } from './disk-full-error.ts';
import { ForeignFileError } from './foreign-file-error.ts';
import type { LogFile } from './log-file.ts';
import { logFile } from './log-file.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

let folder = '';
let path = '';
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'flux-log-'));
  path = join(folder, 'log.db');
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

const pragma = (file: LogFile, name: string): unknown =>
  Object.values(file.db.prepare(`PRAGMA ${name}`).get() ?? {})[0];

const using = <T>(file: LogFile, look: (file: LogFile) => T): T => {
  try {
    return look(file);
  } finally {
    file.db.close();
  }
};

const steps = ['CREATE TABLE a (x)', 'ALTER TABLE a ADD COLUMN y', 'CREATE TABLE b (x)'];

test('a commit waits until the drive has it, on a Mac too', () => {
  using(logFile(path), (file) => {
    expect(pragma(file, 'journal_mode')).toBe('wal');
    // 2 is FULL.
    expect(pragma(file, 'synchronous')).toBe(2);
    expect(pragma(file, 'fullfsync')).toBe(1);
    expect(pragma(file, 'checkpoint_fullfsync')).toBe(1);
    // 2 is memory: on a full disk there is no room for anything else.
    expect(pragma(file, 'temp_store')).toBe(2);
  });
});

test('only the operator can read the file and those beside it', () => {
  using(logFile(path), () => {
    expect(['', '-wal', '-shm'].map((end) => statSync(path + end).mode % 0o1000)).toEqual([
      0o600, 0o600, 0o600,
    ]);
  });
});

test('a new file gets every step, and an older one those it lacks', () => {
  using(logFile(path, steps.slice(0, 1)), (file) => {
    file.db.exec('INSERT INTO a VALUES (7)');
    expect(pragma(file, 'user_version')).toBe(1);
  });
  using(logFile(path, steps), (file) => {
    expect(pragma(file, 'user_version')).toBe(3);
    expect(file.db.prepare('SELECT x, y FROM a').get()).toEqual({ x: 7, y: null });
    expect(file.db.prepare('SELECT count(*) AS n FROM b').get()).toEqual({ n: 0 });
  });
  // None of them twice.
  using(logFile(path, steps), (file) => {
    expect(pragma(file, 'user_version')).toBe(3);
  });
});

test('an upgrade that fails leaves the file as it was', () => {
  using(logFile(path, steps.slice(0, 1)), () => {});
  expect(() => logFile(path, [...steps, 'CREATE TABLE b (x)'])).toThrow('already exists');
  using(logFile(path, steps.slice(0, 1)), (file) => {
    expect(pragma(file, 'user_version')).toBe(1);
    expect(() => file.db.prepare('SELECT y FROM a')).toThrow('no such column');
  });
});

test('after going back to an earlier 3.x the file of the later one still opens', () => {
  using(logFile(path, steps), () => {});
  using(logFile(path, steps.slice(0, 1)), (file) => {
    file.db.exec('INSERT INTO a (x) VALUES (1)');
    // So that the later one does not do its steps again.
    expect(pragma(file, 'user_version')).toBe(3);
  });
  using(logFile(path, steps), (file) => {
    expect(file.db.prepare('SELECT x FROM a').get()).toEqual({ x: 1 });
  });
});

test.each(['CREATE TABLE theirs (x)', 'PRAGMA application_id = 5'])(
  'a database of something else is refused and not touched: %s',
  (made) => {
    const other = new DatabaseSync(path);
    other.exec(made);
    other.close();
    const before = readFileSync(path);
    expect(() => logFile(path)).toThrow(ForeignFileError);
    expect(readFileSync(path).equals(before)).toBe(true);
  },
);

test('nor is what is still in its side file moved', () => {
  const other = new DatabaseSync(path);
  other.exec('PRAGMA journal_mode = WAL; CREATE TABLE theirs (x)');
  // As after a kill: the side file is there, and nobody has it open.
  const copy = join(folder, 'copy.db');
  for (const end of ['', '-wal']) copyFileSync(path + end, copy + end);
  other.close();
  const now = (): Buffer[] => ['', '-wal'].map((end) => readFileSync(copy + end));
  const before = now();
  expect(() => logFile(copy)).toThrow(ForeignFileError);
  expect(now()).toEqual(before);
});

// A database and its journal as a kill in the middle of a write leaves them.
const cutOff = (first: string): string => {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA cache_size = 1; ${first}; BEGIN; CREATE TABLE half (x)`);
  // More than its memory may hold, so it writes some of it before the end.
  db.exec('INSERT INTO half VALUES (zeroblob(100000)), (zeroblob(100000))');
  const copy = join(folder, 'cut.db');
  for (const end of ['', '-journal']) copyFileSync(path + end, copy + end);
  db.close();
  expect(() =>
    new DatabaseSync(copy, { readOnly: true }).prepare('SELECT * FROM sqlite_schema').get(),
  ).toThrow('readonly');
  return copy;
};

test('a first start that was cut off does not keep it from opening', () => {
  using(logFile(cutOff(''), steps), (file) => {
    expect(pragma(file, 'user_version')).toBe(3);
    expect(() => file.db.prepare('SELECT * FROM half')).toThrow('no such table');
  });
});

test('a database of something else is refused also if it was cut off in a write', () => {
  const copy = cutOff('CREATE TABLE theirs (x)');
  expect(() => logFile(copy)).toThrow(ForeignFileError);
  const db = new DatabaseSync(copy);
  expect(db.prepare('SELECT name FROM sqlite_schema').all()).toEqual([{ name: 'theirs' }]);
  expect(db.prepare('PRAGMA journal_mode').get()).toEqual({ journal_mode: 'delete' });
  db.close();
});

test('a step that throws leaves nothing, and the next one works', () => {
  using(logFile(path, steps), (file) => {
    expect(() =>
      file.inOneStep(() => {
        file.sql('INSERT INTO a (x) VALUES (1)').run();
        throw new TypeError('no');
      }),
    ).toThrow('no');
    expect(file.db.isTransaction).toBe(false);
    file.inOneStep(() => file.sql('INSERT INTO a (x) VALUES (2)').run());
    expect(file.db.prepare('SELECT x FROM a').all()).toEqual([{ x: 2 }]);
  });
});

test('a full disk says so and leaves nothing of the step; reading and later writing go on', () => {
  using(logFile(path, steps), (file) => {
    const add = file.db.prepare('INSERT INTO a (x) VALUES (?)');
    const pages = Number(pragma(file, 'page_count'));
    file.db.exec(`PRAGMA max_page_count = ${pages + 2}`);
    const fill = (): void => {
      file.inOneStep(() => {
        for (let at = 0; at < 100; at += 1) add.run('x'.repeat(1000));
      });
    };
    expect(fill).toThrow(DiskFullError);
    expect(file.db.prepare('SELECT count(*) AS n FROM a').get()).toEqual({ n: 0 });
    file.db.exec('PRAGMA max_page_count = 10000');
    fill();
    expect(file.db.prepare('SELECT count(*) AS n FROM a').get()).toEqual({ n: 100 });
  });
});

const failing = (code: string) => () => {
  throw Object.assign(new TypeError(code), { code });
};

// SQLite then says no more than it does with something else in the place of that file.
test('with no room for a side file it says that the disk is full, not "unable to open"', () => {
  logFile(path).db.close();
  mkdirSync(`${path}-wal`);
  expect(() => logFile(path, steps, failing('ENOSPC'))).toThrow(DiskFullError);
  expect(() => logFile(path, steps, failing('EACCES'))).toThrow('unable to open');
  expect(() => logFile(path)).toThrow('unable to open');
  expect(readdirSync(folder)).not.toContain('log.db-room');
});

test('a full disk that Node reports is one too, and hides no other reason', () => {
  const other = join(folder, 'other.db');
  const db = new DatabaseSync(other);
  db.exec('CREATE TABLE theirs (x)');
  db.close();
  expect(() => logFile(other, steps, failing('ENOSPC'))).toThrow(ForeignFileError);
  using(logFile(path, steps), (file) => {
    expect(() => file.inOneStep(failing('ENOSPC'))).toThrow(DiskFullError);
    expect(() => file.inOneStep(failing('EACCES'))).toThrow('EACCES');
  });
});

test('any other error is passed on as it is', () => {
  using(logFile(path, steps), (file) => {
    expect(() => file.inOneStep(() => file.db.prepare('SELECT * FROM nowhere'))).toThrow(
      'no such table',
    );
  });
});

test('what was still in the side file when fluxd was killed is moved out of it at the next start', () => {
  const copy = join(folder, 'copy.db');
  using(logFile(path, steps), (file) => {
    file.db.exec("INSERT INTO a VALUES ('secret', 1); DELETE FROM a");
    for (const end of ['', '-wal']) copyFileSync(path + end, copy + end);
  });
  expect(readFileSync(`${copy}-wal`).includes('secret')).toBe(true);
  using(logFile(copy, steps), () => {
    expect(statSync(`${copy}-wal`).size).toBe(0);
    expect(readFileSync(copy).includes('secret')).toBe(false);
  });
});

const sideFileSize = (): number => statSync(`${path}-wal`).size;

test('while somebody else reads the file it is not wiped, but after a later step it is', () => {
  using(logFile(path, steps), (file) => {
    file.db.exec('INSERT INTO a VALUES (1, 1)');
    const other = new DatabaseSync(path, { readOnly: true });
    other.exec('BEGIN; SELECT * FROM a');
    file.wipe();
    file.inOneStep(() => null);
    expect(sideFileSize()).toBeGreaterThan(0);
    other.close();
    file.inOneStep(() => null);
    expect(sideFileSize()).toBe(0);
    // Only then: it would make every step slower.
    file.inOneStep(() => {
      file.db.exec('INSERT INTO a VALUES (2, 2)');
    });
    expect(sideFileSize()).toBeGreaterThan(0);
  });
});

test('a full disk while wiping is said as such, and later steps are not refused for it', () => {
  using(logFile(path, steps), (file) => {
    file.db.exec('INSERT INTO a VALUES (1, 1)');
    const prepare = vi.spyOn(file.db, 'prepare').mockImplementation(() => {
      throw Object.assign(new Error('database or disk is full'), { errcode: 13 });
    });
    expect(() => {
      file.wipe();
    }).toThrow(DiskFullError);
    expect(file.inOneStep(() => 'stored')).toBe('stored');
    expect(sideFileSize()).toBeGreaterThan(0);
    prepare.mockRestore();
    file.inOneStep(() => null);
    expect(sideFileSize()).toBe(0);
  });
});
