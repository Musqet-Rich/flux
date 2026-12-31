import { afterEach, expect, test } from 'vitest';

import { twoWriters } from '../../test/two-writers.ts';
import type { LogStore } from '../log/log-store.ts';
import { memberRules } from '../log/test/member-rules.ts';
import { model } from '../log/test/model.ts';
import { random } from '../log/test/random.ts';
import type { KeptRows } from './kept-rows.ts';
import { keptRows } from './kept-rows.ts';
import { sessionRows } from './session-rows.ts';

const closers: (() => void)[] = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});

// Gives a look at each store, which keeps its rows from the one time to the next. It says how many there are.
const looks = (): ((store: LogStore) => number) => {
  const kept = new Map<LogStore, KeptRows>();
  return (store) => {
    const rows = kept.get(store) ?? keptRows(store);
    kept.set(store, rows);
    const now = sessionRows(store);
    expect(rows.all()).toEqual(now);
    return now.length;
  };
};

test.each([1, 2, 3, 4, 5, 6, 7, 8])(
  'the kept rows are those that are read afresh, whatever happens to two boxes, seed %i',
  (seed) => {
    const pair = twoWriters(random(seed));
    closers.push(pair.close);
    const look = looks();
    let seen = 0;
    for (let count = 0; count < 150; count += 1) {
      pair.act();
      seen += look(pair.store);
    }
    expect(seen).toBeGreaterThan(300);
  },
);

test.each([
  [2, 1],
  [3, 3],
  [3, 5],
])('so they are in a network of %i boxes that anything happens to, seed %i', (size, seed) => {
  const all = model(random(seed), size, memberRules);
  closers.push(all.close);
  const look = looks();
  const lookAll = (): void => {
    for (const { store } of all.members()) look(store);
  };
  for (let count = 0; count < 100; count += 1) {
    all.act();
    lookAll();
  }
  all.gather();
  lookAll();
  all.eraseAll();
  lookAll();
  expect(all.members().length).toBeGreaterThan(1);
});
