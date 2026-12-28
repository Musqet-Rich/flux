import { afterEach, beforeEach, expect, test } from 'vitest';

import { DiskFullError } from './disk-full-error.ts';
import { holding } from './holding.ts';
import type { LogFile } from './log-file.ts';
import { logFile } from './log-file.ts';

import type { LogWorld } from './test/logs.ts';
import { logs } from './test/logs.ts';

let world: LogWorld;
let file: LogFile;
beforeEach(() => {
  world = logs.world();
});
afterEach(() => {
  file.db.close();
  world.close();
});

const failWith = (error: Error): LogFile => ({
  ...file,
  inOneStep: () => {
    throw error;
  },
});

test('a page is given though the disk has no room to note the damage in it', () => {
  const store = world.open();
  const by = logs.writer('a');
  const first = by.text('later', {});
  logs.give(store, first, by.text('later', {}));
  logs.edit(world.folder, "UPDATE entries SET text = '{' WHERE seq = 2");
  file = logFile(`${world.folder}/log.db`);
  expect(holding(failWith(new DiskFullError('test'))).after(by.log, 0)).toEqual([first]);
  expect(store.whole(by.log)).toBe(2);
  // Anything else is not hidden.
  expect(() => holding(failWith(new TypeError('test'))).after(by.log, 0)).toThrow(TypeError);
  expect(holding(file).after(by.log, 0)).toEqual([first]);
  expect(store.whole(by.log)).toBe(1);
});
