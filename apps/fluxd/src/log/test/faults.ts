import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { DatabaseSync, StatementSync } from 'node:sqlite';

// Things that go wrong while a test runs. Each gives what ends it, and twice is as good as once.

type Prepare = (this: DatabaseSync, text: string) => unknown;

// SQLite gives this error for each statement with these words, from the `first` one on.
const inStatement = (words: string, errcode: number, first = 1): (() => void) => {
  const real: Prepare = Reflect.get(DatabaseSync.prototype, 'prepare');
  let count = 0;
  const prepare = new Proxy(real, {
    apply: (target, database: DatabaseSync, given: [string]) => {
      if (given[0].includes(words)) {
        count += 1;
        if (count >= first) throw Object.assign(new TypeError('it fails'), { errcode });
      }
      return Reflect.apply(target, database, given);
    },
  });
  Object.assign(DatabaseSync.prototype, { prepare });
  return () => {
    Object.assign(DatabaseSync.prototype, { prepare: real });
  };
};

// The drive cannot be read from the third row on that is asked for by its number.
const inRows = (errcode: number): (() => void) => {
  const real: () => unknown = Reflect.get(StatementSync.prototype, 'get');
  let count = 0;
  const get = new Proxy(real, {
    apply: (target, statement: StatementSync, given: [unknown?]) => {
      if (typeof given[0] === 'number') {
        count += 1;
        if (count > 2) throw Object.assign(new TypeError('it fails'), { errcode });
      }
      return Reflect.apply(target, statement, given as []);
    },
  });
  Object.assign(StatementSync.prototype, { get });
  return () => {
    Object.assign(StatementSync.prototype, { get: real });
  };
};

// Stops before this change of the name of a file, as a kill does.
const inRename = (last: number): (() => void) => {
  const { renameSync } = fs;
  let count = 0;
  const put = (now: typeof renameSync): void => {
    Object.assign(fs, { renameSync: now });
    syncBuiltinESMExports();
  };
  put((from, to) => {
    count += 1;
    if (count === last) throw new TypeError('killed');
    renameSync(from, to);
  });
  return () => {
    put(renameSync);
  };
};

export const faults = { inStatement, inRows, inRename };
