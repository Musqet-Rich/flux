import type { KnownEntry, QueueItem } from '@flux/protocol';
import { expect, test } from 'vitest';

import { madeEntries } from './made-entries.ts';
import { trialLoops } from './trial-loops.ts';

const { queue, ended } = madeEntries;

const carryOn = (time: number, id: string, status: QueueItem['status']): KnownEntry =>
  queue(time, { id, what: 'carry_on', status });

const wrongIn = (entries: readonly KnownEntry[]): string[] =>
  trialLoops({ entries, restarts: [] } as unknown as Parameters<typeof trialLoops>[0]);

const cut = [carryOn(1, 'first', 'given'), ended(2, { how: 'cut', read: ['first'] })];
const again = 'one carries on again though its last "carry on" was cut (second)';

test('a "carry on" that was cut gets no other by itself', () => {
  expect(wrongIn([...cut, carryOn(3, 'second', 'given')])).toEqual([again]);
});

// After a long time away it is held until somebody writes, and then goes in front of what they wrote.
test.each(['operator', 'session:lead'])('one that a word of %s frees is right', (from) => {
  const word = { id: 'word', from };
  expect(
    wrongIn([
      ...cut,
      carryOn(3, 'second', 'held'),
      carryOn(4, 'second', 'waiting'),
      queue(4, { ...word, status: 'waiting' }),
      carryOn(5, 'second', 'given'),
      queue(6, word),
    ]),
  ).toEqual([]);
});

test('an order only to be known has nobody carry on', () => {
  const order = { id: 'order', from: 'session:lead', onlyToKnow: true };
  expect(
    wrongIn([
      ...cut,
      queue(3, { ...order, status: 'waiting' }),
      queue(4, order),
      carryOn(4, 'second', 'given'),
    ]),
  ).toEqual([again]);
});
