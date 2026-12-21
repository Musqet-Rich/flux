import { expect, test } from 'vitest';

import { replyQuestion } from './reply-question.ts';

const quiet = { level: 'done', summary: 'status: x / needs: none / next: y' } as const;
const asking = { level: 'info', summary: 'status: x / needs: pick one / next: y' } as const;
const loose = { level: 'blocked', summary: 'stuck on CI' } as const;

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
  expect(replyQuestion({ text, notifies: [quiet, loose] })).toBe(question);
});

// The question is already structured: a notify with a `needs:`.
test('a notify that asks something leaves the reply no question of its own', () => {
  expect(replyQuestion({ text: 'Merge?', notifies: [quiet, asking] })).toBeNull();
});
