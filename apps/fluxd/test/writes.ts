import fs from 'node:fs';
import { type FileHandle, open } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

// What a file is flushed with once it is open, which Node exports nowhere.
const ownFile = await open(import.meta.filename);
const handles = Object.getPrototypeOf(ownFile) as FileHandle;
await ownFile.close();

const { exec } = Object.getOwnPropertyDescriptors(DatabaseSync.prototype);
const { sync } = Object.getOwnPropertyDescriptors(handles);
const { fsyncSync } = fs;

// fluxd waits for the drive at every commit (1-log, 3.1) and after what it writes beside the log, such
// as its key. This was much of the time that the tests took, and if the drive of a busy computer stands
// still, so do all of them. fluxd has no way to turn it off, so the tests take it out of what fluxd says
// to SQLite and to Node, in their own process only. A program that a test starts is not touched.
// Nothing else is changed: a commit is still one, also for whoever opens the file after a kill. Only
// if the power fails is it not, and no test can have that happen.
const quick = (): void => {
  if (!exec.value || !sync?.value) throw new TypeError('it is flushed in some other way');
  const value = new Proxy(exec.value, {
    apply: (real, db, [sql]: [string]) => {
      const without = sql
        .replaceAll('fullfsync = 1', 'fullfsync = 0')
        .replaceAll(/synchronous = (?:FULL|EXTRA|NORMAL)/gu, 'synchronous = OFF');
      Reflect.apply(real, db, [without]);
    },
  });
  Object.defineProperty(DatabaseSync.prototype, 'exec', { ...exec, value });
  Object.defineProperty(handles, 'sync', { ...sync, value: () => Promise.resolve() });
  Object.assign(fs, { fsyncSync: () => {} });
  syncBuiltinESMExports();
};

// As fluxd does them.
const full = (): void => {
  Object.defineProperty(DatabaseSync.prototype, 'exec', exec);
  Object.defineProperty(handles, 'sync', sync ?? {});
  Object.assign(fs, { fsyncSync });
  syncBuiltinESMExports();
};

const mark = '// @full-writes';
// What looks like it and is not: whoever wrote it would believe that the file has full writes.
const slip = /^\s*\/[/*]+\s*(?:@(?!vitest-|ts-).*|full\W?writes?\W*)$/iu;

// Whether the text of a test file asks for them, in its first line. One about a crash, a kill, a
// restart, a full disk, damage and its repair, or about what is flushed does. A restart in good order does not count.
const isFull = (file: string): boolean => {
  const [first, ...others] = file.split(/\r?\n/u);
  if (first === mark) return true;
  const wrong = [first ?? '', ...others].find((line) => slip.test(line));
  if (wrong === undefined) return false;
  throw new TypeError(`"${wrong}" is not "${mark}" in the first line`);
};

export const writes = { quick, full, isFull };
