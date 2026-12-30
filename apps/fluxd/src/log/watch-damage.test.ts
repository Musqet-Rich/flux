// @full-writes
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { StartError } from '../start-error.ts';
import type { LogStore } from './log-store.ts';
import type { LogWorld, Writer } from './test/logs.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';
import { watchDamage } from './watch-damage.ts';

slowDrive();

let world: LogWorld;
let store: LogStore;
let by: Writer;
let texts: string[];
const resume = vi.fn<() => void>();
const warn = vi.fn<(sentence: string) => void>();

const spoil = (seq: number): void => {
  logs.edit(world.folder, `UPDATE entries SET text = '{' WHERE seq = ${String(seq)}`);
};
// Lets what was put off happen.
const later = (): Promise<void> => Promise.resolve();

beforeEach(() => {
  vi.resetAllMocks();
  world = logs.world();
  store = world.open();
  by = logs.writer('a');
  texts = ['queue', 'steer', 'queue', 'steer'].map((value) =>
    by.text('setting', { name: 'send', value }),
  );
  logs.give(store, ...texts);
});
afterEach(() => {
  world.close();
});

test('a read that finds damage has the other boxes asked, once and not in the middle of it', async () => {
  watchDamage({ store, resume, warn });
  await later();
  expect(resume).not.toHaveBeenCalled();
  spoil(4);
  store.values('setting');
  expect(resume).not.toHaveBeenCalled();
  await later();
  expect(resume).toHaveBeenCalledOnce();
  // Still damaged, and something else has changed.
  logs.give(store, logs.writer('b').text('setting', { name: 'send', value: 'steer' }));
  await later();
  expect(resume).toHaveBeenCalledOnce();
});

test('what is damaged again after it was put right is asked for again', async () => {
  watchDamage({ store, resume, warn });
  for (const count of [1, 2]) {
    spoil(4);
    store.values('setting');
    // oxlint-disable-next-line eslint/no-await-in-loop
    await later();
    expect(resume).toHaveBeenCalledTimes(count);
    store.take(texts);
    // oxlint-disable-next-line eslint/no-await-in-loop
    await later();
  }
  expect(resume).toHaveBeenCalledTimes(2);
});

test('what was damaged before the start is asked for too', async () => {
  spoil(4);
  store.values('setting');
  watchDamage({ store, resume, warn });
  await later();
  expect(resume).toHaveBeenCalledOnce();
});

test('if asking goes wrong nobody else notices, and the next change tries it again', async () => {
  resume.mockImplementationOnce(() => {
    throw new StartError('something private');
  });
  watchDamage({ store, resume, warn });
  spoil(4);
  store.values('setting');
  await later();
  expect(warn.mock.calls).toEqual([
    ['what the disk has damaged could not be asked for from the other boxes.'],
  ]);
  logs.give(store, logs.writer('b').text('setting', { name: 'send', value: 'steer' }));
  await later();
  expect(resume).toHaveBeenCalledTimes(2);
});

test('once it is ended nothing is asked any more', async () => {
  const end = watchDamage({ store, resume, warn });
  spoil(4);
  store.values('setting');
  end();
  await later();
  store.take(texts);
  spoil(3);
  store.after(by.log, 0);
  await later();
  expect(resume).not.toHaveBeenCalled();
});

test('once it is ended it does not listen any more', () => {
  const unwatch = vi.fn<() => void>();
  watchDamage({ store: { damaged: () => [], watch: () => unwatch }, resume, warn })();
  expect(unwatch).toHaveBeenCalledOnce();
});
