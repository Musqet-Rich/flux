import { expect, test } from 'vitest';

import { Thing } from '../../test/thing.ts';
import { lowestInSight } from './lowest-in-sight.ts';

const box = { top: 0, bottom: 100 };

const start = (scrollTop: number): Thing[] => {
  const things: Thing[] = [];
  const names = [...Array.from({ length: 19 }, () => 'item'), 'ag'];
  things.push(...names.map((name) => new Thing(50, things, { scrollTop }, name)));
  return things;
};
const lowest = (things: Thing[]): Element | undefined =>
  lowestInSight({ children: things } as never, box);

// The lower edge is in the one at 10.
test('it is the last message that begins above the lower edge', () => {
  const things = start(-475);
  expect(things[10]?.getBoundingClientRect().top).toBe(75);
  expect(lowest(things)).toBe(things[10]);
});

test.each([14, 15, 16, 17, 18])('one at %i that is not shown changes nothing', (hidden) => {
  const things = start(-325);
  for (const one of things.slice(hidden, hidden + 1)) one.height = 0;
  // What is below it takes less room now.
  expect(lowest(things)).toBe(things[12]);
});

test('there is none while what is being written fills the box', () => {
  const things = start(-100);
  for (const written of things.slice(-1)) written.height = 400;
  expect(lowest(things)).toBeUndefined();
});
