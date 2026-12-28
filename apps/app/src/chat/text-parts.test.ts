import { expect, test } from 'vitest';

import { textParts } from './text-parts.ts';

const links = (text: string): (string | undefined)[] =>
  textParts(text).flatMap((part) =>
    part.kind === 'code' ? [] : part.spans.map(({ link }) => link),
  );

test('keeps line breaks, and takes blocks of code apart', () => {
  const text = 'One\ntwo\n\n```ts\nconst a = 1;\n\n  b();\n```\nafter';
  expect(textParts(text)).toEqual([
    { kind: 'words', spans: [{ text: 'One\ntwo' }] },
    { kind: 'code', text: 'const a = 1;\n\n  b();' },
    { kind: 'words', spans: [{ text: 'after' }] },
  ]);
  expect(textParts('')).toEqual([]);
});

test('a block ends at a mark like its own, or at the end while it is being written', () => {
  expect(textParts('````\n```\nx\n````')).toEqual([{ kind: 'code', text: '```\nx' }]);
  expect(textParts('~~~\n```\n~~~')).toEqual([{ kind: 'code', text: '```' }]);
  expect(textParts('```\n```ts')).toEqual([{ kind: 'code', text: '```ts' }]);
  expect(textParts('```sh\nnpm te')).toEqual([{ kind: 'code', text: 'npm te' }]);
});

test('an address of the web is a link, without the mark that ends the sentence', () => {
  expect(textParts('See https://example.invalid/a_(b), or (http://example.invalid/c).')).toEqual([
    {
      kind: 'words',
      spans: [
        { text: 'See ' },
        { text: 'https://example.invalid/a_(b)', link: 'https://example.invalid/a_(b)' },
        { text: ', or (' },
        { text: 'http://example.invalid/c', link: 'http://example.invalid/c' },
        { text: ').' },
      ],
    },
  ]);
});

test('nothing else is ever a link', () => {
  for (const text of [
    'javascript:alert(1)',
    'data:text/html,<b>x</b>',
    'file:///etc/hosts',
    '[a](javascript:alert(1))',
    'https://',
    'http://[bad',
  ]) {
    expect(links(text)).toEqual([undefined]);
  }
  expect(links('```\nhttps://example.invalid\n```')).toEqual([]);
});
