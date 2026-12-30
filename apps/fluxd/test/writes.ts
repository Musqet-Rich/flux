import { DatabaseSync } from 'node:sqlite';

const { exec } = Object.getOwnPropertyDescriptors(DatabaseSync.prototype);

// Every commit of fluxd waits until the drive itself has it (1-log, 3.1), and for that the drive
// empties its whole cache. On a Mac this was most of the time that the tests took. fluxd has no way
// to turn it off, so the tests take it out of what fluxd says to SQLite, in their own process only.
// A program that a test starts is not touched. Nothing else is changed: a commit is still one.
const quick = (): void => {
  if (!exec.value) throw new TypeError('SQLite has no exec');
  const value = new Proxy(exec.value, {
    apply: (real, db, [sql]: [string]) => {
      Reflect.apply(real, db, [sql.replaceAll('fullfsync = 1', 'fullfsync = 0')]);
    },
  });
  Object.defineProperty(DatabaseSync.prototype, 'exec', { ...exec, value });
};

// As fluxd does them.
const full = (): void => {
  Object.defineProperty(DatabaseSync.prototype, 'exec', exec);
};

const mark = '// @full-writes';
// What looks like it and is not: whoever wrote it would believe that the file has full writes.
const slip = /^\s*\/[/*]+\s*(?:@(?!vitest-|ts-).*|full\W?writes?\W*)$/iu;

// Whether the text of a test file asks for them, in its first line. One about a crash, a kill, a
// restart, a full disk, damage and its repair, or the settings themselves does.
const isFull = (file: string): boolean => {
  const [first, ...others] = file.split(/\r?\n/u);
  if (first === mark) return true;
  const wrong = [first ?? '', ...others].find((line) => slip.test(line));
  if (wrong === undefined) return false;
  throw new TypeError(`"${wrong}" is not "${mark}" in the first line`);
};

export const writes = { quick, full, isFull };
