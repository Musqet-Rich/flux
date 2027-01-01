import type { KnownEntry } from '@flux/protocol';
import { expect, test } from 'vitest';

import { madeEntries } from './made-entries.ts';
import { trialLeft } from './trial-left.ts';
import { type Tried, waysOf } from './trial-ways.ts';

const { queue, opens, report, rests, setting } = madeEntries;

const of = (session: string, one: KnownEntry): KnownEntry => ({ ...one, session });
const named = (id: string): KnownEntry =>
  queue(2, { id: 'had', what: 'wake', reports: [{ id }], turn: 'early' });
const deleted = (time: number): KnownEntry =>
  ({
    ...rests(time),
    session: 'builder',
    kind: 'session.deleted',
    body: { deleted: true },
  }) as never;
const order = queue(5, { id: 'order', from: 'session:boss', turn: 'it' });
// Its agent begins with that message in that turn.
const starts = rests(6, {
  card: { now: 'a', before: null, message: 'order', turn: 'it', compacted: null, role: 'lead' },
});

const wrongIn = (entries: readonly KnownEntry[], says: string): string[] => {
  const text = `Your team now, as \`flux_read\` shows it:\nReport b\nNew to you: 1. ${says}\n\n[From x]`;
  const tried = {
    entries,
    texts: new Map([['order', text]]),
    team: {
      directors: ['one', 'next'],
      members: new Map([
        ['one', ['builder']],
        ['web', []],
      ]),
    },
  } as unknown as Tried;
  return trialLeft(tried, waysOf(tried));
};
const wrong = (said: number, left: number): string[] => [
  `order says that ${String(said)} more wait, and it is ${String(left)}`,
];

const three = ['a', 'b', 'c'].map((id) => report(1, 'builder', id));

test('it says how many wait besides those that it shows, neither more nor fewer', () => {
  const log = [...three, order, starts];
  expect(wrongIn(log, '2 more wait for you')).toEqual([]);
  expect(wrongIn(log, '3 more wait for you')).toEqual(wrong(3, 2));
  expect(wrongIn(log, '1 more waits for you')).toEqual(wrong(1, 2));
  expect(wrongIn(log, '')).toEqual(wrong(0, 2));
  expect(wrongIn([report(1, 'builder', 'b'), order, starts], '')).toEqual([]);
});

test('those that it was given before do not wait, unless they came back', () => {
  expect(wrongIn([...three, named('a'), order, starts], '1 more waits for you')).toEqual([]);
  const back = queue(3, { id: 'had', what: 'wake', reports: [{ id: 'a' }], status: 'removed' });
  expect(wrongIn([...three, named('a'), back, order, starts], '2 more wait for you')).toEqual([]);
});

test('it counts at the moment that its text is made, as its agent begins', () => {
  const late = report(6, 'builder', 'd');
  expect(wrongIn([...three, order, late, starts], '3 more wait for you')).toEqual([]);
  expect(wrongIn([...three, order, starts, late], '2 more wait for you')).toEqual([]);
  // An agent that runs already begins nothing.
  const later = report(7, 'builder', 'e');
  expect(wrongIn([...three, order, late, later], '2 more wait for you')).toEqual([]);
});

test('only the last time that it was given counts, and not at all if it came back', () => {
  const before = queue(3, { id: 'order', from: 'session:boss', turn: 'first' });
  const began = rests(4, {
    card: {
      now: 'a',
      before: null,
      message: 'order',
      turn: 'first',
      compacted: null,
      role: 'lead',
    },
  });
  const log = [...three, before, began, report(4, 'builder', 'd'), order, starts];
  expect(wrongIn(log, '3 more wait for you')).toEqual([]);
  expect(wrongIn(log, '2 more wait for you')).toEqual(wrong(2, 3));
  const removed = queue(7, { id: 'order', from: 'session:boss', status: 'removed' });
  expect(wrongIn([...log, removed], '2 more wait for you')).toEqual([]);
});

test('nothing waits of a Builder that is deleted', () => {
  expect(wrongIn([...three, deleted(2), order, starts], '')).toEqual([]);
});

test('for a Director none waits that another one was given, once its turn is over', () => {
  const chosen = setting(0, { name: 'director', value: 'one' });
  const leads = ['a', 'b', 'c'].map((id) => report(1, 'web', id));
  const had = of('next', named('a'));
  const runs = of('next', opens(2, 'early', 'message'));
  const over = of('next', rests(3));
  const log = [chosen, ...leads, had, runs];
  expect(wrongIn([...log, over, order, starts], '1 more waits for you')).toEqual([]);
  expect(wrongIn([...log, order, starts], '2 more wait for you')).toEqual([]);
  // For a Lead it is no matter what somebody else was given.
  const lead = [...three, of('next', named('a')), order, starts];
  expect(wrongIn(lead, '2 more wait for you')).toEqual([]);
});
