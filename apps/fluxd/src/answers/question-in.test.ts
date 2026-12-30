import { expect, test } from 'vitest';

import { questionIn } from './question-in.ts';

test.each([
  ['Shall I go on?', 'Shall I go on?'],
  ['It is done. All passes. Shall I push it?', 'Shall I push it?'],
  // Broken into lines.
  ['I looked.\nShall I add\nan index?', 'Shall I add an index?'],
  // Not the first, and not what comes after it.
  ['Why so slow? It lacks an index.\n\nAdd one?\n\nI would.', 'Add one?'],
  ['Which one?\n\n1. The first\n2. The **second**?', 'The second?'],
  ['## **Ready** to `push` to [main](https://example.invalid/a?b=c)?', 'Ready to push to main?'],
  ['Do you want a cache, e.g. one in memory?', 'Do you want a cache, e.g. one in memory?'],
  ['He said "are you sure?"', 'He said "are you sure?"'],
  ['Rename snake_case_name to _this_?', 'Rename snake_case_name to this?'],
  // What stands as code is what it is about.
  [
    'Shall I delete `*.log` in **all** of `__tests__`?',
    'Shall I delete *.log in all of __tests__?',
  ],
  ['Is 3 * 4 right?', 'Is 3 * 4 right?'],
  ['終わりました。続けますか？', '続けますか？'],
  // What a program says is no question of the agent.
  ['Shall I?\n\n```\nOverwrite? \nReally?\n```', 'Shall I?'],
  ['Is \u202Eit\u2066 \u0007 right?', 'Is it right?'],
])('of %j it takes the sentence that asks', (text, asked) => {
  expect(questionIn(text)).toBe(asked);
});

test.each(['', 'All done.', '```\nSure?\n```', 'See https://example.invalid/?a=b for more.'])(
  'there is none in %j',
  (text) => {
    expect(questionIn(text)).toBeUndefined();
  },
);

test('a long one is cut, and no character in two', () => {
  const found = questionIn(`${'x'.repeat(198)}😀${'y'.repeat(50)}?`);
  expect(found).toBe(`${'x'.repeat(198)}…`);
});

test('it takes no time to speak of, whatever is in the text', () => {
  const long = ['"', '[', '_', '*', '? ', '! ', '(', '\n- ', '`'].map((one) => one.repeat(50_000));
  const begun = performance.now();
  for (const text of long) questionIn(`${text}?`);
  expect(performance.now() - begun).toBeLessThan(2000);
});
