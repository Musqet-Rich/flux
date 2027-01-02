// @full-writes
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { Copier } from './copier.ts';
import { copier } from './copier.ts';
import type { LogStore } from './log-store.ts';
import type { LogWorld } from './test/logs.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

// Who is waited for before a damaged entry is given up, while some boxes are of a version that copies
// nothing. None of them is connected here.

const [older, newer] = [logs.boxId('older'), logs.boxId('newer')];

let world: LogWorld;
let store: LogStore;
beforeEach(() => {
  world = logs.world();
  store = world.open();
});
afterEach(() => {
  world.close();
});

// Of which boxes it is known that they copy nothing.
const copierThatKnows = (...old: string[]): Copier =>
  copier(
    store,
    {
      box: logs.boxId('me'),
      isFull: () => true,
      others: () => [older, newer],
      cannotCopy: (box) => old.includes(box),
    },
    { ask: () => {}, tell: () => {} },
  );

const spoiltLogOf = (writer: string): void => {
  const by = logs.writer(writer);
  logs.give(store, by.text('setting', { name: 'compact-at', value: 100_001 }));
  logs.edit(world.folder, "UPDATE entries SET text = '{'");
  store.after(by.log, 0);
};

test.each([
  ['nobody that copies is left', [older, newer], 1],
  ['one that copies is away', [older], 0],
  ['it is not known what the others can', [], 0],
])('if %s, so many are given up', (_, old, lost) => {
  spoiltLogOf('gone');
  copierThatKnows(...old).resume();
  expect(store.odd().lost).toBe(lost);
});

test('one that copies nothing is waited for in the log that it wrote itself', () => {
  spoiltLogOf('older');
  copierThatKnows(older, newer).resume();
  expect(store.odd().lost).toBe(0);
});
