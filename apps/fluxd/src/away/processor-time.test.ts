import { expect, test } from 'vitest';

import { processorTime } from './processor-time.ts';

const one = (user: number, idle: number) => ({
  times: { user, nice: 0, sys: 100, idle, irq: 0 },
});

test('it is what one processor has counted, busy or idle', () => {
  expect(processorTime([one(100, 800), one(700, 200)])).toBe(1000);
  expect(processorTime()).toBeGreaterThan(0);
});

test('a system that does not tell of its processors', () => {
  expect(processorTime([])).toBeUndefined();
});
