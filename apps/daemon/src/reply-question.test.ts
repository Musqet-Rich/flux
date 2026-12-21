import { expect, test } from 'vitest';

import { replyQuestion } from './reply-question.ts';

test.each([
  ['Shall I merge it?', 'Shall I merge it?'],
  ['Done.\n\n  A or B?  \n\n', 'A or B?'],
  ['Line one?\r\nThen this?', 'Then this?'],
  ['Done.\n**Merge?**', '**Merge?'],
  ['_Which one?_ ', '_Which one?'],
  ['Run `make?`', 'Run `make?'],
  ['**Merged.**', null],
  ['Which one?\nDone.', null],
  ['See https://x.test/a?b=1 for details', null],
  ['Use a?.b here', null],
  ['', null],
])('text %j gives %j', (text, question) => {
  expect(replyQuestion(text)).toBe(question);
});
