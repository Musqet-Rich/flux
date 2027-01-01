import type { KnownEntry, TurnEnded } from '@flux/protocol';
import { expect, test } from 'vitest';

import { madeEntries } from './made-entries.ts';
import { trialDropped } from './trial-dropped.ts';

const { ended, orders, queue } = madeEntries;

const item = (time: number, id: string, status: 'waiting' | 'held' | 'removed'): KnownEntry =>
  queue(time, { id, what: 'carry_on', mode: 'steer', status });
const word = orders(4, { id: 'word', by: 'app:phone', text: 'the last' });
const removed = item(6, 'carry-on', 'removed');
const letGo = item(5, 'carry-on', 'waiting');

// Which messages the operator's went in place of, if its last turn ended so, "carry on" was held, and then
// this happened.
const replacedIn = (how: TurnEnded['how'], ...then: readonly KnownEntry[]): readonly string[] =>
  trialDropped([ended(1, { how }), item(2, 'carry-on', 'held'), ...then]).replaced;

test('a message of the operator goes in place of "carry on", also of one that it lets go first', () => {
  expect(replacedIn('out', word, removed)).toEqual(['carry-on']);
  expect(replacedIn('out', word, letGo, removed)).toEqual(['carry-on']);
});

test('not if anything else came in between', () => {
  const another = item(5, 'another', 'waiting');
  expect(replacedIn('out', word, another, removed)).toEqual([]);
  expect(replacedIn('out', word, another, letGo, removed)).toEqual([]);
  expect(replacedIn('out', word, letGo, item(5, 'another', 'removed'), removed)).toEqual([]);
  expect(replacedIn('out', word, { ...letGo, session: 'other' }, removed)).toEqual([]);
  expect(replacedIn('out', word, item(5, 'carry-on', 'held'), removed)).toEqual([]);
});

test('nor after a crash, or without a message of the operator to it', () => {
  expect(replacedIn('cut', word, letGo, removed)).toEqual([]);
  expect(replacedIn('out', letGo, removed)).toEqual([]);
  const order = orders(4, { id: 'word', by: 'session:lead', text: 'the last' });
  expect(replacedIn('out', order, letGo, removed)).toEqual([]);
  const elsewhere = { ...word, body: { ...word.body, to: 'other' } } as KnownEntry;
  expect(replacedIn('out', elsewhere, letGo, removed)).toEqual([]);
});
