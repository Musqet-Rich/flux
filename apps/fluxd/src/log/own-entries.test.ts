// @full-writes
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { LogStore } from './log-store.ts';
import type { OwnEntry } from './own-entries.ts';
import { ownEntries } from './own-entries.ts';
import type { LogWorld } from './test/logs.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

let world: LogWorld;
let store: LogStore;
let told: number[][];
let isHeard: boolean;
let end: () => void;

const write = (...values: number[]): void => {
  store.append(values.map((value) => ({ kind: 'setting', body: { name: 'compact-at', value } })));
};
const numbers = (entries: readonly OwnEntry[]): number[] => entries.map(({ seq }) => seq);

beforeEach(() => {
  world = logs.world();
  store = world.open();
  [told, isHeard] = [[], true];
  write(100_001);
  end = ownEntries({
    store,
    isHeard: () => isHeard,
    told: (entries) => {
      told.push(numbers(entries));
    },
  });
});
afterEach(() => {
  end();
  world.close();
});

test('each that is written from now on is told of once, in order', () => {
  write(100_002, 100_003);
  write(100_004);
  expect(told).toEqual([[2, 3], [4]]);
  end();
  write(100_005);
  expect(told).toHaveLength(2);
});

test('the entries of others are not', () => {
  logs.give(store, logs.writer('a').text('setting', { name: 'compact-at', value: 100_009 }));
  expect(told).toEqual([]);
});

test('what was written while nobody was there is not told of later', () => {
  isHeard = false;
  write(100_002);
  isHeard = true;
  write(100_003);
  expect(told).toEqual([[3]]);
});

test('one that the disk has damaged stops none of the later ones for good', () => {
  logs.edit(
    world.folder,
    "CREATE TRIGGER bad AFTER INSERT ON entries WHEN new.seq = 2 BEGIN UPDATE entries SET text = '{' WHERE seq = 2; END",
  );
  write(100_002);
  write(100_003);
  write(100_004);
  expect(told.flat()).not.toContain(2);
  expect(told.at(-1)).toEqual([4]);
});

test('those before a damaged one that was written with them are told of once', () => {
  logs.edit(
    world.folder,
    "CREATE TRIGGER bad AFTER INSERT ON entries WHEN new.seq = 4 BEGIN UPDATE entries SET text = '{' WHERE seq = 4; END",
  );
  write(100_002, 100_003, 100_004);
  write(100_005);
  write(100_006);
  expect(told).toEqual([[2, 3], [5], [6]]);
});
