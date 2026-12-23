import type { CodeRef } from '@flux/protocol';
import { expect, test } from 'vitest';

import { renderRefs } from './render-refs.ts';

const file = 'a\nb\nc\nd\n';

const lines = (path: string, startLine: number, endLine: number): CodeRef => ({
  path,
  rev: 'worktree',
  range: { startLine, endLine },
});

test('a message without comments is unchanged', () => {
  expect(renderRefs('hello', [], [])).toBe('hello');
});

test('a comment renders its words, then the path, range and lines it is on', () => {
  const out = renderRefs('fix this', [{ ref: lines('src/x.ts', 2, 3), text: 'Swap them' }], [file]);
  expect(out).toBe(
    'fix this\n\nMy comment on src/x.ts:2-3:\n\n> Swap them\n\n```src/x.ts:2-3\nb\nc\n```',
  );
});

test('a whole-file ref renders up to 200 lines without a range', () => {
  const long = Array.from({ length: 300 }, (_, i) => `l${i}`).join('\n');
  const out = renderRefs(
    'see',
    [{ ref: { path: 'big.ts', rev: 'abc' }, text: 'Split it' }],
    [long],
  );
  expect(out.startsWith('see\n\nMy comment on big.ts:\n\n> Split it\n\n```big.ts\nl0\n')).toBe(
    true,
  );
  expect(out).toContain('l199\n');
  expect(out).not.toContain('l200\n');
});

test('each comment keeps its words by its own code, in order, an unavailable file marked', () => {
  const out = renderRefs(
    'two',
    [
      { ref: lines('gone.ts', 1, 1), text: 'first' },
      { ref: lines('a.ts', 4, 4), text: 'second' },
      { ref: lines('a.ts', 1, 1), text: 'third' },
    ],
    [null, file, file],
  );
  expect(out).toBe(
    [
      'two',
      'My comment on gone.ts:1-1:',
      '> first',
      '```gone.ts:1-1\n(unavailable)\n```',
      'My comment on a.ts:4-4:',
      '> second',
      '```a.ts:4-4\nd\n```',
      'My comment on a.ts:1-1:',
      '> third',
      '```a.ts:1-1\na\n```',
    ].join('\n\n'),
  );
});

test('a blank message starts at the first comment, and a comment with no words is its code', () => {
  const comments = [
    { ref: lines('a.ts', 1, 1), text: 'why?' },
    { ref: lines('a.ts', 2, 2), text: ' ' },
  ];
  expect(renderRefs(' ', comments, [file, file])).toBe(
    'My comment on a.ts:1-1:\n\n> why?\n\n```a.ts:1-1\na\n```\n\n```a.ts:2-2\nb\n```',
  );
});

test('words of several lines stay one quote, and backticks in the code cannot close its block', () => {
  const out = renderRefs(
    'x',
    [{ ref: lines('a.md', 1, 3), text: 'Use:\n\n```ts\nlet a;\n```\n' }],
    ['```sh\nls\n```\n'],
  );
  expect(out).toBe(
    [
      'x',
      'My comment on a.md:1-3:',
      '> Use:\n>\n> ```ts\n> let a;\n> ```',
      '````a.md:1-3\n```sh\nls\n```\n````',
    ].join('\n\n'),
  );
});
