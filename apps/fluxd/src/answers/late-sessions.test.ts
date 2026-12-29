import { expect, test } from 'vitest';

import { LateSessions } from './late-sessions.ts';

test('remembers which, and takes a thousand for all', () => {
  const late = new LateSessions();
  for (const at of Array.from({ length: 1000 }).keys()) late.add(String(at));
  expect([late.has('0'), late.has('999'), late.has('other')]).toEqual([true, true, false]);
  late.add('0');
  expect(late.has('other')).toBe(false);
  late.add('1000');
  expect([late.has('0'), late.has('other')]).toEqual([true, true]);
});
