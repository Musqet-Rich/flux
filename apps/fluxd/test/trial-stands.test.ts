import type { KnownEntry } from '@flux/protocol';
import { expect, test } from 'vitest';

import { aFile } from './a-file.ts';
import { madeEntries } from './made-entries.ts';
import { trialStands } from './trial-stands.ts';
import { withFile } from './with-file.ts';

const { queue, ended, rests, account } = madeEntries;
const minute = 60_000;
const file = aFile('abc');

// It stands at rest, and the log grows by an entry of its own every minute until then.
const until = (minutes: number, ...waiting: readonly KnownEntry[]): KnownEntry[] => [
  rests(0),
  ...waiting,
  ...Array.from({ length: minutes }, (_, at) => ended((at + 1) * minute, {})),
];

const stands = (
  entries: readonly KnownEntry[],
  cameAt?: number,
  { asleep = [], gone = [] }: Partial<Parameters<typeof trialStands>[0]> = {},
): string[] =>
  trialStands({
    restarts: [],
    entries,
    asleep,
    gone,
    came: new Map(cameAt === undefined ? [] : [[file.named.id, cameAt * minute]]),
  });

const word = queue(0, { id: 'word', from: 'operator', status: 'waiting' });
const late = queue(0, {
  id: 'late',
  from: 'operator',
  status: 'waiting',
  message: withFile('late', file),
});
const hit = ['one stands for minutes with something to do (finished, null)'];

test('a word that nobody gives to it for minutes is found', () => {
  expect(stands(until(6, word))).toEqual([]);
  expect(stands(until(7, word))).toEqual(hit);
});

test('one whose files are missing waits for as long as it takes, and then no longer than others', () => {
  expect(stands(until(60, late))).toEqual([]);
  expect(stands(until(60, late), 54)).toEqual([]);
  expect(stands(until(60, late), 53)).toEqual(hit);
});

test('what the same sender wrote after that waits for 10 minutes more, and what others wrote does not', () => {
  expect(stands(until(16, late, word))).toEqual([]);
  expect(stands(until(17, late, word))).toEqual(hit);
  const order = queue(0, { id: 'order', from: 'session:lead', status: 'waiting' });
  expect(stands(until(7, late, order))).toEqual(hit);
});

test('what the same sender wrote before that waits no longer than others', () => {
  const after = { ...late, stamp: 1, time: 1 };
  expect(stands(until(6, word, after))).toEqual([]);
  expect(stands(until(7, word, after))).toEqual(hit);
});

test('one that is written again while its files are missing does not hold up the others anew', () => {
  const again = [
    { ...late, stamp: 8 * minute, time: 8 * minute },
    { ...late, stamp: 16 * minute, time: 16 * minute },
  ];
  const inOrder = (minutes: number): KnownEntry[] =>
    [...until(minutes, late, word), ...again].toSorted((a, b) => a.time - b.time);
  expect(stands(inOrder(16))).toEqual([]);
  expect(stands(inOrder(17))).toEqual(hit);
});

test('the time before the account was there again does not count, also if the computer slept since', () => {
  const waits = rests(0, { run: 'waiting_for_account', why: 'no_account' });
  const out = account(0, 20 * minute);
  // It sleeps from the 19th minute on, and the next entry comes so long after it woke up.
  const wakes = (after: number): string[] =>
    stands([out, waits, word, ended((500 + after) * minute, {})], undefined, {
      asleep: [{ from: 19 * minute, to: 500 * minute }],
    });
  expect(wakes(13)).toEqual([]);
  expect(wakes(14)).toEqual([
    'one stands for minutes with something to do (waiting_for_account, no_account)',
  ]);
});

test('nor does the time without a fluxd', () => {
  const gone = [{ from: 2 * minute, to: 5 * minute }];
  expect(stands(until(9, word), undefined, { gone })).toEqual([]);
  expect(stands(until(10, word), undefined, { gone })).toEqual(hit);
});
