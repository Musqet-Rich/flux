import { expect, test } from 'vitest';

import { turnHow } from './turn-how.ts';

test('the five ways a turn ends, and no other', () => {
  expect(['finished', 'stopped', 'failed', 'cut', 'out'].every((how) => turnHow(how))).toBe(true);
  expect(turnHow('service')).toBe(false);
});
