import { expect, test } from 'vitest';

import { madeEntries } from './made-entries.ts';
import { trialSpeakers } from './trial-speakers.ts';
import { type Tried, waysOf } from './trial-ways.ts';

const { queue, setting, orders } = madeEntries;

// The Director gives an order, and somebody else is Director so much later than the Lead was given it.
const wrongIn = (later: number, who: string): string[] => {
  const tried = {
    entries: [
      setting(0, { name: 'director', value: 'boss' }),
      orders(1, { id: 'order', by: 'session:boss', text: 'work' }),
      queue(1, { id: 'order', from: 'session:boss', status: 'waiting' }),
      queue(5, { id: 'order', from: 'session:boss' }),
      setting(5 + later, { name: 'director', value: 'next' }),
    ],
    read: ['order'],
    texts: new Map([['order', `[From ${who}]\n\nwork`]]),
    team: { directors: ['boss', 'next'], members: new Map([['one', []]]) },
  } as unknown as Tried;
  return trialSpeakers(tried, waysOf(tried));
};

const [now, former] = ['the Director, "undefined"', 'a former Director, "undefined"'];

test('one that is replaced at the moment of its order may be named as either', () => {
  expect(wrongIn(0, now)).toEqual([]);
  expect(wrongIn(0, former)).toEqual([]);
  expect(wrongIn(1, now)).toEqual([]);
  expect(wrongIn(1, former)).toEqual([`order for one is from ${now}, and says ${former}`]);
});
