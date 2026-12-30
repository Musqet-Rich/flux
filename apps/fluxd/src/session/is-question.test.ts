import { expect, test } from 'vitest';

import { isQuestion } from './is-question.ts';

test.each([
  ['Which one?', true],
  ['**Which one?**\n', true],
  ['Which one? I took the first.', false],
  ['', false],
])('whether the last words are a question: %j', (last, is) => {
  expect(isQuestion(last)).toBe(is);
});
