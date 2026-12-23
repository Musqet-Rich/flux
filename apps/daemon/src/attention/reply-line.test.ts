import { expect, test } from 'vitest';

import { replyLine } from './reply-line.ts';

test.each([
  ['All merged.\nNext is the release.', 'All merged. Next is the release.'],
  ['## Status\n\n**Two PRs** are open.', 'Two PRs are open.'],
  [
    '---\n\n# Done\n- `main` is green\n- [#12](https://example.com/12) merged',
    'main is green #12 merged',
  ],
  ['> 1. Go on item 2', '1. Go on item 2'],
  ['## Only a heading', 'Only a heading'],
  ['edit `apps/**/*.ts` now, 2 ** 3', 'edit apps/**/*.ts now, 2 ** 3'],
  ['**Merged `abc`.** Next.', 'Merged abc. Next.'],
  ['```ts\r\nconst a = 1;\r\n```\r\n', 'const a = 1;'],
  ['Keep a * b, snake_case and #12.', 'Keep a * b, snake_case and #12.'],
])('%j reads as %j', (text, line) => {
  expect(replyLine(text)).toBe(line);
});

test.each(['', ' \n\t', '---\n```\n```'])('%j has no line', (text) => {
  expect(replyLine(text)).toBeNull();
});

test('a long reply is capped', () => {
  expect(replyLine('word '.repeat(5000))).toHaveLength(118);
});
