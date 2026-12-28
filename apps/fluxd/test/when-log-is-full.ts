import { DatabaseSync } from 'node:sqlite';

// Runs something while the disk has no room for the log to work itself out again.
export const whenLogIsFull = async (run: () => Promise<void>): Promise<void> => {
  const real: (text: string) => void = Reflect.get(DatabaseSync.prototype, 'exec');
  const exec = new Proxy(real, {
    apply: (target, database, given: [string]) => {
      if (given[0].startsWith('DROP TABLE')) {
        throw Object.assign(new TypeError('no room'), { errcode: 13 });
      }
      Reflect.apply(target, database, given);
    },
  });
  Object.assign(DatabaseSync.prototype, { exec });
  try {
    await run();
  } finally {
    Object.assign(DatabaseSync.prototype, { exec: real });
  }
};
