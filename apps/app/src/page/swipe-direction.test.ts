import { expect, test } from 'vitest';

import { swipeDirection } from './swipe-direction.ts';

const swipe = (x: number, toX: number, toY = 0): string | undefined =>
  swipeDirection({ x, y: 0 }, { x: toX, y: toY }, 390);

test('knows a swipe from a tap, a scroll and what the browser takes at the edges', () => {
  expect(swipe(100, 200)).toBe('right');
  expect(swipe(200, 100)).toBe('left');
  expect(swipe(100, 159)).toBeUndefined();
  expect(swipe(100, 200, 60)).toBeUndefined();
  expect(swipe(24, 200)).toBeUndefined();
  expect(swipe(366, 100)).toBeUndefined();
});
