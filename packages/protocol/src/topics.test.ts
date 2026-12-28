import { expect, test } from 'vitest';

import golden from './golden/topics.json' with { type: 'json' };
import type { Topic } from './topics.ts';
import { topics } from './topics.ts';

test.each(golden.topics)('$name', ({ of, value, good }) => {
  expect(topics.has(of)).toBe(true);
  expect(topics.understands(of as Topic, value)).toBe(good);
});

test('there is an example of every topic, and an unknown one is told', () => {
  const named = new Set(golden.topics.map(({ of }) => of));
  expect([...named].toSorted()).toEqual([...topics.all].toSorted());
  expect(topics.has('weather')).toBe(false);
  expect(topics.has('constructor')).toBe(false);
});
