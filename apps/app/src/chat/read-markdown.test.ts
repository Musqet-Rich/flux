import { expect, test, vi } from 'vitest';

import type { Block } from './markdown-tree.ts';
import { readLimits } from './read-limits.ts';
import { readMarkdown } from './read-markdown.ts';

const read = (text: string): Block[] => (readMarkdown(text) ?? []).map(({ block }) => block);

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
  // Another list too, as it counts for itself, and a number that was written is never changed.
  expect(starts(`1. a\n2. b\n${code}\n1. c\n2. d`)).toEqual([1, 1]);
  expect(starts(`5. a\n6. b\n${code}3. c`)).toEqual([5, 3]);
  expect(starts(`1. a\n${code}1. b\n1. c`)).toEqual([1, 2]);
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
  const leadsTo = 'example.invalid';
  expect(inside('[a](https://example.invalid/?a=1&amp;b=2)')).toEqual([
    { kind: 'link', href, leadsTo, inside: [text('a')] },
  ]);
  // A picture, also as the label of a link.
  expect(inside(`![cat](${href})`)).toEqual([
    { kind: 'link', href, leadsTo, inside: [text('cat')] },
  ]);
  expect(inside(`[![cat](https://other.invalid/c.png)](${href})`)).toEqual([
    { kind: 'link', href, leadsTo, inside: [text('cat')] },
  ]);
  expect(inside(`![](${href})`)).toEqual([{ kind: 'link', href, inside: [text(href)] }]);
  expect(inside('![cat](data:image/png,x)')).toEqual([text('cat'), text(' (data:image/png,x)')]);
});

test('an address with a user name in it is text', () => {
  const address = 'https://bank.example@evil.example/';
  expect(inside(address)).toEqual([text(address)]);
  expect(inside(`<${address}>`)).toEqual([text(address)]);
  expect(inside(`[a](${address})`)).toEqual([text('a'), text(` (${address})`)]);
});

test('a link says where it leads, unless its label is its address', () => {
  const href = 'https://other.invalid/';
  const leadsTo = 'other.invalid';
  for (const label of ['https://bank.invalid/', 'bank.ch', 'https://other.invalid/a', 'it']) {
    expect(inside(`[${label}](${href})`)).toEqual([
      { kind: 'link', href, leadsTo, inside: [text(label)] },
    ]);
  }
  for (const written of [href, `<${href}>`, `[${href}](${href})`, `[other.invalid](${href})`]) {
    expect(inside(written)).toMatchObject([{ kind: 'link', href, leadsTo: undefined }]);
  }
});

test('nothing in the label of a link turns the writing round', () => {
  const href = 'https://other.invalid/';
  expect(inside(`[\u202Ea **\u2067b** \`\u202Dc\`](${href})`)).toEqual([
    {
      kind: 'link',
      href,
      leadsTo: 'other.invalid',
      inside: [
        text('a '),
        { kind: 'strong', inside: [text('b')] },
        text(' '),
        { kind: 'code', text: 'c' },
      ],
    },
  ]);
  expect(inside('[\u202Ea](docs/b.md)')).toEqual([text('a'), text(' (docs/b.md)')]);
});

test('an address kept for later is shown, and what uses it is drawn again', () => {
  const before = readMarkdown('See [1].');
  const parts = readMarkdown('See [1].\n\n[1]: https://example.invalid/a');
  expect(before?.[0]?.mark).toContain('See [1].');
  expect(parts?.[0]?.links).not.toBe(before?.[0]?.links);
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

// Without a limit the first ones take a second for a tenth of these letters, and a hundred times that
// for all of them.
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
  ['marks', '*'],
  ['code that is not closed', '```-!\\'],
  ['brackets that are not closed', '[\\'],
  ['lists in lists', '* * '],
])('200,000 letters do not hold up the page: %s', { timeout: 10_000 }, (_name, piece) => {
  const start = performance.now();
  readMarkdown(`:  \n${piece.repeat(200_000 / piece.length)})é.\\|)`);
  expect(performance.now() - start).toBeLessThan(2000);
});

test('a message looks the same however slow or busy the device is', () => {
  const written = 'The **quick** `fox`.\n\n- a\n- b\n\n'.repeat(500);
  const clock = vi.spyOn(performance, 'now');
  let now = 0;
  clock.mockImplementation(() => (now += 1000));
  const slow = readMarkdown(written);
  clock.mockRestore();
  expect(slow).toHaveLength(1000);
  expect(slow).toEqual(readMarkdown(written));
});

test('a message that is being written may cost less', () => {
  const written = `${'*a"'.repeat(350)}a**`;
  expect(readMarkdown(written, readLimits('whole'))).toBeDefined();
  expect(readMarkdown(written, readLimits('writing'))).toBeUndefined();
});

const label = (run: number): string => `[${'`'.repeat(run)}](https://example.invalid/)`;

test('a very long run of backticks in a label is not looked through', () => {
  expect(readMarkdown(label(20_000))).toBeUndefined();
  expect(readMarkdown(Array.from({ length: 20 }, () => label(5000)).join('\n\n'))).toBeUndefined();
  expect(inside(label(500))).toEqual([
    {
      kind: 'link',
      href: 'https://example.invalid/',
      leadsTo: 'example.invalid',
      inside: [text('`'.repeat(500))],
    },
  ]);
});

// Counted, and not timed: each of these took seconds, or many of them would.
test.each([
  ['an item with short lines', '- ', '(\n'],
  ['its second paragraph', '- a\n\n  ', '~\n'],
  ['an item in a quote', '> - ', '**\n'],
  ['a quote in an item', '- > ', 'a\n'],
  ['marks in an item', '- ', ':*a'],
  ['short paragraphs', '', 'a\n\n'],
  ['closed marks', '', '*a* '],
])('200,000 letters are not looked through again and again: %s', (_name, start, piece) => {
  let looked = 0;
  const { draw, look } = readLimits('whole');
  const limits = {
    draw,
    look: (letters: number) => {
      looked += letters;
      look(letters);
    },
  };
  expect(readMarkdown(start + piece.repeat(200_000 / piece.length), limits)).toBeUndefined();
  expect(looked).toBeGreaterThan(2_000_000);
  expect(readMarkdown(start + piece.repeat(20))).toBeDefined();
});

test('long lists are formatted', () => {
  const items = Array.from({ length: 4000 }, (_, at) => `- item ${String(at)} with a few words`);
  expect(readMarkdown(items.join('\n'), readLimits('writing'))).toHaveLength(1);
  expect(readMarkdown(items.slice(0, 2000).join('\n\n'), readLimits('writing'))).toHaveLength(1);
  const lines = 'one line of an item that goes on\n  '.repeat(100);
  expect(readMarkdown(`- ${lines}\n`.repeat(5), readLimits('writing'))).toHaveLength(1);
});

test('a long and honest message is far from the limits', () => {
  const part = 'See `a_b`, __init__, 2 * 3, [it](https://example.invalid/), **b** and a[0].\n';
  expect(readMarkdown(`${part.repeat(10)}\n`.repeat(250), readLimits('writing'))).toHaveLength(250);
});

test('many addresses kept for later are one string, not one for each part', () => {
  const written = Array.from({ length: 300 }, (_, at) => `[k${String(at)}]: b\n\n`).join('');
  const parts = readMarkdown(written);
  expect(parts).toHaveLength(300);
  expect(parts?.every(({ mark }) => mark.length < 40)).toBe(true);
});
