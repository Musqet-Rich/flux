import { expect, test } from 'vitest';

import { turnResult } from './turn-result.ts';

test.each([
  [true, 'needs_you', 'question'],
  [false, 'finished', null],
])('a turn that ended with a question needs somebody: %j', (asks, run, why) => {
  expect(turnResult({ how: 'finished' }, asks)).toMatchObject({ run, why });
});

test('a turn that was stopped asks nothing', () => {
  expect(turnResult({ how: 'stopped' }, true)).toMatchObject({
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
  const { stopped } = turnResult({ how: 'out', why, reason: 'No more.' }, false);
  expect(stopped).toBe(`${words}, so your last turn stopped before its end.`);
});
