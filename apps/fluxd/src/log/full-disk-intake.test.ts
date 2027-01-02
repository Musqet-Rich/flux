// @full-writes
import { execFileSync } from 'node:child_process';
import { copyFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { DiskFullError } from './disk-full-error.ts';
import { facts } from './facts.ts';
import { intake } from './intake.ts';
import { logFile } from './log-file.ts';
import { logs } from './test/logs.ts';

// The update from rc.3 on a disk without room (1-log, 3.5), and what a limited member brings there.

const { limited } = logs;
const by = logs.writer('a');
const inFile = `${by.log}', 1, '${by.text('setting', { name: 'send', value: 'steer' })}`;
// How rc.3 made it, whatever this fluxd has added since. What is worked out is worked out anew.
const rc3 = `
  CREATE TABLE entries (
    log TEXT NOT NULL, seq INTEGER NOT NULL, text TEXT NOT NULL, PRIMARY KEY (log, seq)
  ) STRICT;
  CREATE TABLE clocks (box TEXT PRIMARY KEY, ahead INTEGER NOT NULL) STRICT;
  CREATE TABLE lost (log TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY (log, seq)) STRICT;
  PRAGMA application_id = 1179408435; PRAGMA user_version = 1; PRAGMA journal_mode = WAL;
  INSERT INTO entries VALUES ('${inFile}')`;

let world: ReturnType<typeof logs.world>;
let path = '';
let hasRoom = true;
beforeEach(() => {
  world = logs.world();
  path = join(world.folder, 'log.db');
  hasRoom = false;
});
afterEach(() => {
  world.close();
});

const open = (): ReturnType<typeof logFile> =>
  logFile(path, undefined, (probe) => {
    if (!hasRoom) throw Object.assign(new TypeError('ENOSPC'), { code: 'ENOSPC' });
    writeFileSync(probe, '');
  });

// How a stop leaves the file, and how a kill does: with the last changes in its side file only.
const ends: [string, () => void][] = [
  [
    'a stop',
    () => {
      logs.edit(world.folder, rc3);
    },
  ],
  [
    'a kill',
    () => {
      const db = new DatabaseSync(path);
      db.exec(rc3);
      for (const end of ['', '-wal']) copyFileSync(path + end, `${path}${end}-then`);
      db.close();
      for (const end of ['', '-wal']) renameSync(`${path}${end}-then`, path + end);
    },
  ],
];

test.each(ends)(
  'after %s and an update from rc.3 it opens and reads, and the first count waits for room',
  (_name, make) => {
    make();
    // SQLite can then make no second side file, which is what happens on a full disk.
    execFileSync('mkfifo', [`${path}-shm`]);
    const file = open();
    file.db.exec('PRAGMA max_page_count = 1');
    const known = facts(file, logs.boxId('me'), () => true);
    known.bringUpToDate('3.0.1');
    expect(known.inForce('setting').map(({ body }) => body)).toEqual([
      { name: 'send', value: 'steer' },
    ]);

    const brought = intake(file, () => 0);
    const bring = (then = (): void => {}): void => {
      file.inOneStep(() => {
        brought.admits(limited, 5, true);
        file.sql('INSERT INTO entries VALUES (?, 1, ?)').run(`${by.log}x`, 'x');
        then();
      });
    };
    const stored = (): unknown[] => file.db.prepare('SELECT log FROM entries').all();
    const counted = (): unknown[] => file.db.prepare('SELECT * FROM intake').all();
    expect(brought.overToday(limited)).toBeUndefined();
    expect(bring).toThrow(DiskFullError);

    rmSync(`${path}-shm`);
    hasRoom = true;
    file.db.exec('PRAGMA max_page_count = 100000');
    // There is room to begin, and not to finish.
    expect(() => {
      bring(() => {
        throw Object.assign(new TypeError('full'), { errcode: 13 });
      });
    }).toThrow(DiskFullError);
    expect(stored()).toHaveLength(1);
    expect(counted).toThrow('no such table');
    expect(brought.overToday(limited)).toBeUndefined();

    bring();
    expect(stored()).toHaveLength(2);
    expect(counted()).toEqual([{ box: limited, day: 0, logs: 1, bytes: 5 }]);
    file.db.close();
  },
);
