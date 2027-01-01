import * as real from 'node:fs/promises';
import { setImmediate as nextTurn } from 'node:timers/promises';

import type { DiskReads } from '../src/repos/look-in-folder.ts';
import { OpenLooks } from '../src/repos/open-looks.ts';

export interface SlowDisk {
  readonly looks: OpenLooks;
  // What was asked of the disk, such as `readdir /a/folder`.
  readonly asked: string[];
  // Reads of these, each a path or one read of it such as `readdir /a/folder`, give no answer until `answer`, which is for all of them if it names none.
  readonly hang: (...paths: readonly string[]) => void;
  readonly answer: (...paths: readonly string[]) => void;
  // Resolves once only reads that give no answer are left. What comes of a read is asked within a turn or two.
  readonly settled: () => Promise<void>;
  // The file system that these are on. The others are on that of the top.
  readonly onDrive: (...paths: readonly string[]) => void;
  // lstat fails for these.
  readonly unknown: (...paths: readonly string[]) => void;
}

const addTo =
  (set: Set<string>) =>
  (...paths: readonly string[]): void => {
    for (const path of paths) set.add(path);
  };

const driveOf = async (
  path: string,
  { drive, lost }: Record<'drive' | 'lost', ReadonlySet<string>>,
): ReturnType<DiskReads['lstat']> => {
  if (lost.has(path)) throw new TypeError('no answer');
  const one = await real.lstat(path);
  return { dev: drive.has(path) ? -1 : one.dev, isDirectory: () => one.isDirectory() };
};

// The real disk, but for what a test says of it.
export const slowDisk = (): SlowDisk => {
  const asked: string[] = [];
  // What ends the wait of each.
  const hanging = new Map<string, PromiseWithResolvers<void>>();
  const drive = new Set<string>();
  const lost = new Set<string>();
  let atWork = 0;
  const ask = async <T>(name: string, path: string, read: () => Promise<T>): Promise<T> => {
    asked.push(`${name} ${path}`);
    await (hanging.get(path) ?? hanging.get(`${name} ${path}`))?.promise;
    atWork += 1;
    try {
      return await read();
    } finally {
      atWork -= 1;
    }
  };
  const settled = async (turns = 0): Promise<void> => {
    if (turns === 5) return;
    await nextTurn();
    await settled(atWork === 0 ? turns + 1 : 0);
  };
  const looks = new OpenLooks({
    readdir: (path, how) => ask('readdir', path, () => real.readdir(path, how)),
    readFile: (path, how) => ask('readFile', path, () => real.readFile(path, how)),
    realpath: (path) => ask('realpath', path, () => real.realpath(path)),
    stat: (path) => ask('stat', path, () => real.stat(path)),
    lstat: (path) => ask('lstat', path, () => driveOf(path, { drive, lost })),
  });
  return {
    looks,
    asked,
    hang: (...paths) => {
      for (const path of paths) hanging.set(path, Promise.withResolvers());
    },
    answer: (...paths) => {
      for (const path of paths.length === 0 ? [...hanging.keys()] : paths) {
        hanging.get(path)?.resolve();
        hanging.delete(path);
      }
    },
    settled,
    onDrive: addTo(drive),
    unknown: addTo(lost),
  };
};
