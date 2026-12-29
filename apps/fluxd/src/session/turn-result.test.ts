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

test.each([
  ['service', 'The service could not be reached'],
  ['limit', 'The account that paid was used up'],
  ['billing', 'The account that paid was refused'],
  ['signed-out', 'The account that paid was signed out'],
] as const)('an agent that is to carry on hears what stopped it: %s', (why, words) => {
  const { stopped } = turnResult({ how: 'out', why, reason: 'No more.' }, '');
  expect(stopped).toBe(`${words}, so your last turn stopped before its end.`);
});
