import { expect, test } from 'vitest';

import type { Block } from './markdown-tree.ts';
import { readLimits } from './read-limits.ts';
import { readMarkdown } from './read-markdown.ts';

// With time enough, however busy the machine is.
const read = (text: string): Block[] =>
  (
    readMarkdown(
      text,
      readLimits('whole', () => 0),
    ) ?? []
  ).map(({ block }) => block);

const starts = (text: string): (number | undefined)[] =>
  read(text).flatMap((block) => (block.kind === 'list' ? [block.start] : []));

const text = (words: string): object => ({ kind: 'text', text: words });

const check = (isDone: boolean): object => ({ kind: 'check', isDone });
const words = (...all: object[]): object => ({ kind: 'words', inside: all });

const inside = (written: string): unknown =>
  read(written).flatMap((block) => (block.kind === 'words' ? block.inside : []));

test('--- is a divider', () => {
  expect(read('One\n\n---\n\ntwo').map(({ kind }) => kind)).toEqual(['words', 'divider', 'words']);
});

test('a block of code opened with four marks may have blocks with three in it', () => {
  const guide = 'Do this:\n\n```sh\nnpm test\n```\n\nThen that.';
  expect(read(`\`\`\`\`markdown\n${guide}\n\`\`\`\`\nafter`)).toEqual([
    { kind: 'code', language: 'markdown', text: guide },
    { kind: 'words', inside: [text('after')] },
  ]);
});

test('numbers go on after a block of code, and a list may begin at any', () => {
  const code = '```sh\nx\n```\n';
  expect(starts(`1. a\n${code}2. b\n${code}\n3. c\n4. d`)).toEqual([1, 2, 3]);
  expect(starts(`1. a\n2. b\n${code}1. c\n${code}1. d`)).toEqual([1, 3, 4]);
  expect(starts('7. a\n8. b')).toEqual([7]);
  expect(starts(`1. a\n${code}5. b`)).toEqual([1, 5]);
  // Another list, as something else is said first.
  expect(starts(`1. a\n${code}\nNow the others:\n\n1. b`)).toEqual([1, 1]);
  expect(starts(`- a\n${code}1. b`)).toEqual([undefined, 1]);
});

test('the box of a thing to do is on the line it belongs to', () => {
  expect(read('- [x] a\n  - [ ] b\n- [ ]')).toEqual([
    {
      kind: 'list',
      start: undefined,
      items: [
        [
          words(check(true), text('a')),
          { kind: 'list', start: undefined, items: [[words(check(false), text('b'))]] },
        ],
        [words(text('[ ]'))],
      ],
    },
  ]);
  expect(read('- [x] a\n\n- b')).toEqual([
    {
      kind: 'list',
      start: undefined,
      items: [[words(check(true), text('a'))], [words(text('b'))]],
    },
  ]);
});

test('HTML and character names are text', () => {
  expect(read('<b onclick="x">a</b> &lt;i&gt; R&amp;D `&amp;`')).toEqual([
    {
      kind: 'words',
      inside: [
        text('<b onclick="x">'),
        text('a'),
        text('</b>'),
        text(' <i> R&D '),
        { kind: 'code', text: '&amp;' },
      ],
    },
  ]);
  expect(inside('<script>\nalert(1)\n</script>')).toEqual([
    text('<script>'),
    text('\nalert(1)\n'),
    text('</script>'),
  ]);
  // What comes below it is still Markdown.
  expect(read('<details>\n```\nx\n```').map(({ kind }) => kind)).toEqual(['words', 'code']);
});

test('a link that may not be followed says where it would have led', () => {
  expect(inside('[a](javascript:x)')).toEqual([text('a'), text(' (javascript:x)')]);
  expect(inside('[a](javascript&#58;x)')).toEqual([text('a'), text(' (javascript:x)')]);
  expect(inside('[a](docs/b.md)')).toEqual([text('a'), text(' (docs/b.md)')]);
  const href = 'https://example.invalid/?a=1&b=2';
  expect(inside('[a](https://example.invalid/?a=1&amp;b=2)')).toEqual([
    { kind: 'link', href, inside: [text('a')] },
  ]);
  // A picture, also as the label of a link.
  expect(inside(`![cat](${href})`)).toEqual([{ kind: 'link', href, inside: [text('cat')] }]);
  expect(inside(`[![cat](https://other.invalid/c.png)](${href})`)).toEqual([
    { kind: 'link', href, inside: [text('cat')] },
  ]);
  expect(inside(`![](${href})`)).toEqual([{ kind: 'link', href, inside: [text(href)] }]);
  expect(inside('![cat](data:image/png,x)')).toEqual([text('cat'), text(' (data:image/png,x)')]);
});

test('an address kept for later is shown, and changes the mark of what uses it', () => {
  const before = readMarkdown('See [1].');
  const parts = readMarkdown('See [1].\n\n[1]: https://example.invalid/a');
  expect(before?.[0]?.mark).toContain('See [1].');
  expect(parts?.[0]?.mark).not.toBe(before?.[0]?.mark);
  const href = 'https://example.invalid/a';
  expect(parts?.[1]?.block).toEqual({
    kind: 'words',
    inside: [text('[1]: '), { kind: 'link', href, inside: [text(href)] }],
  });
});

test('what is too much to draw is not read', () => {
  expect(readMarkdown('> '.repeat(100_000))).toBeUndefined();
  expect(readMarkdown(`${'> '.repeat(60)}a`)).toBeUndefined();
  expect(readMarkdown(`${'*a **b '.repeat(60)}${'** *'.repeat(60)}`)).toBeDefined();
  // 18,000 letters that would be 9 million cells.
  const wide = `${'|a'.repeat(3000)}|\n${'|-'.repeat(3000)}|\n${'a\n'.repeat(3000)}`;
  expect(readMarkdown(wide)).toBeUndefined();
  expect(read('| a |\n|---|\n| b |')).toHaveLength(1);
});

// Without a limit on its time the first ones take a second for a tenth of these letters, and a
// hundred times that for all of them.
test.each([
  ['emphasis', '(*1. '],
  ['addresses', 'www.*'],
  ['both', "'**1. |"],
  ['addresses and emphasis', '_www.'],
  ['a long line', 'word '],
  ['one word', 'a'],
  ['brackets', '['],
  ['links', '[a]('],
  ['items', '- '],
  ['numbers', '1. '],
  ['code', '`'],
  ['blanks', ' '],
  ['lines', '- a\n'],
  ['open tags', '<a '],
])('200,000 letters do not hold up the page: %s', { timeout: 10_000 }, (_name, piece) => {
  const start = performance.now();
  readMarkdown(`:  \n${piece.repeat(200_000 / piece.length)})é.\\|)`);
  expect(performance.now() - start).toBeLessThan(2000);
});

test('stops when its time is over', () => {
  let now = 0;
  const limits = readLimits('writing', () => (now += 20));
  expect(readMarkdown('a *b* c '.repeat(20), limits)).toBeUndefined();
});
