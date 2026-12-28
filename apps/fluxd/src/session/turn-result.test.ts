import { expect, test } from 'vitest';

import { turnResult } from './turn-result.ts';

test.each([
  ['Which one?', 'needs_you'],
  ['**Which one?**\n', 'needs_you'],
  ['Which one? I took the first.', 'finished'],
  ['', 'finished'],
])('whether the last words are a question: %j', (last, run) => {
  expect(turnResult({ how: 'finished' }, last).run).toBe(run);
});

test('a turn that was stopped asks nothing', () => {
  expect(turnResult({ how: 'stopped' }, 'Which one?')).toMatchObject({
    how: 'stopped',
    run: 'finished',
  });
});
