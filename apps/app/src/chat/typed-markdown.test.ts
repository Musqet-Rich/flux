import { expect, test } from 'vitest';

import { hostileTexts } from '../../test/hostile-texts.ts';
import type { Block } from './markdown-tree.ts';
import { readLimits } from './read-limits.ts';
import { readMarkdown } from './read-markdown.ts';

// As a person typed it.
const typed = (text: string): readonly Block[] | undefined =>
  readMarkdown(text, readLimits('whole'), 'person')?.map(({ block }) => block);
const words = (text: string): object => ({ kind: 'words', inside: [{ kind: 'text', text }] });
const list = (...items: object[][]): object => ({ kind: 'list', start: undefined, items });
const code = (text: string): object => ({ kind: 'words', inside: [{ kind: 'code', text }] });
const line = { kind: 'divider' };
const toDo = (isDone: boolean, text: string): object => ({
  kind: 'words',
  inside: [
    { kind: 'check', isDone },
    { kind: 'text', text },
  ],
});

test('each line that was ended stays one, in a paragraph, an item and a quote', () => {
  expect(typed('a\nb\nc')).toEqual([words('a\nb\nc')]);
  expect(typed('- a\n  b\nc\n- d')).toEqual([list([words('a\nb\nc')], [words('d')])]);
  expect(typed('> a\n> b')).toEqual([{ kind: 'quote', inside: [words('a\nb')] }]);
  expect(typed('- > a\n  > b')).toEqual([list([{ kind: 'quote', inside: [words('a\nb')] }])]);
});

test('also in code that goes on in the next line', () => {
  expect(typed('`a\nb`')).toEqual([code('a\nb')]);
  expect(typed('``a`\n`b``')).toEqual([code('a`\n`b')]);
  expect(typed('`` `a`\nb ``')).toEqual([code('`a`\nb')]);
  // An agent's is one line, as Markdown has it.
  expect(readMarkdown('`a\nb`')?.[0]?.block).toEqual(code('a b'));
});

const python = 'fix this:\ndef f():\n    if a:\n        return 1\n  b';

test('what was indented stays so, in a paragraph, a quote and an item', () => {
  const inside = (before: string, first = before): string =>
    first + python.replaceAll('\n', `\n${before}`);
  expect(typed(python)).toEqual([words(python)]);
  expect(typed('a:\n\tb')).toEqual([words('a:\n\tb')]);
  expect(typed(inside('> '))).toEqual([{ kind: 'quote', inside: [words(python)] }]);
  expect(typed(inside('  ', '- '))).toEqual([list([words(python)])]);
  expect(typed(`- a\n\n${inside('  ')}`)).toEqual([list([words('a'), words(python)])]);
  expect(typed(`a\n\n  b:\n   c`)).toEqual([words('a'), words('  b:\n   c')]);
  // An agent wraps its lines, and Markdown takes the blanks away.
  expect(readMarkdown('a\n    b')?.[0]?.block).toEqual(words('a\nb'));
});

test('a line that was wrapped by hand, and marks in lines that are indented, are as typed', () => {
  expect(typed('1. a long line\n   that goes on\n2. b')).toMatchObject([
    { items: [[words('a long line\nthat goes on')], [words('b')]] },
  ]);
  expect(typed('- [ ] a\n      b\n- [x] c')).toMatchObject([
    { items: [[{ inside: [{ kind: 'check' }, { text: 'a\n    b' }] }], [{}]] },
  ]);
  expect(typed('a\n    **b**\n    `c\n      d`')).toMatchObject([
    {
      inside: [
        { text: 'a\n    ' },
        { kind: 'strong' },
        { text: '\n    ' },
        { kind: 'code', text: 'c\n      d' },
      ],
    },
  ]);
});

test('a thing to do shows its box once, also with an empty line before the next', () => {
  expect(typed('- [x] a\n      b\n\n- [ ] c')).toEqual([
    list([toDo(true, 'a\n    b')], [toDo(false, 'c')]),
  ]);
});

test('dashes right below a text are a line across, and no heading', () => {
  expect(typed('Title\n---\nmore')).toEqual([words('Title'), line, words('more')]);
  expect(typed('One\ntwo\n----------')).toEqual([words('One\ntwo'), line]);
  expect(typed('- a\n  ---\n  b')).toEqual([list([words('a'), line, words('b')])]);
  expect(typed('> a\n> ---')).toEqual([{ kind: 'quote', inside: [words('a'), line] }]);
  // Too few for a line.
  expect(typed('Title\n--\nmore')).toEqual([words('Title\n--\nmore')]);
  expect(readMarkdown('Title\n---')?.[0]?.block.kind).toBe('heading');
});

test('=== below a text stays as it was typed', () => {
  expect(typed('Title\n===\nmore')).toEqual([words('Title\n===\nmore')]);
  expect(typed('- a\n  ===')).toEqual([list([words('a\n===')])]);
  expect(readMarkdown('Title\n===')?.[0]?.block.kind).toBe('heading');
});

// The numbers of a list, and of those in its items.
const numbersOf = (blocks: readonly Block[] | undefined): unknown =>
  blocks?.flatMap((block) =>
    block.kind === 'list' ? [[block.start, block.numbers, block.items.map(numbersOf)]] : [],
  );

test.each([
  ['1. a\n3. b', [[1, [1, 3], [[], []]]]],
  ['5. a\n5. b\n2. c', [[5, [5, 5, 2], [[], [], []]]]],
  ['2) a\n\n0) b', [[2, [2, 0], [[], []]]]],
  ['999999999. a\n1. b', [[999_999_999, [999_999_999, 1], [[], []]]]],
  ['1. a\n\n   4. b\n   2. c\n3. d', [[1, [1, 3], [[[4, [4, 2], [[], []]]], []]]]],
  ['- a\n\n  7. b\n  9. c', [[undefined, undefined, [[[7, [7, 9], [[], []]]]]]]],
  // Nor do they go on after a piece of code.
  [
    '1. a\n\n```\nb\n```\n\n1. c',
    [
      [1, [1], [[]]],
      [1, [1], [[]]],
    ],
  ],
])('the numbers that were typed stay: %j', (text, numbers) => {
  expect(numbersOf(typed(text))).toEqual(numbers);
});

test('the numbers in a quote stay too, and those of an agent count up', () => {
  const quote = typed('> 1. a\n> 3. b')?.[0];
  expect(quote).toMatchObject({ kind: 'quote', inside: [{ kind: 'list', numbers: [1, 3] }] });
  const its = readMarkdown('1. a\n3. b')?.map(({ block }) => block);
  expect(numbersOf(its)).toEqual([[1, undefined, [[], []]]]);
});

test('all else is read as from an agent', () => {
  const text =
    '# One\n\n**a** *b* ~~c~~ `d` [e](https://example.invalid/) <b>\n\n- f\n- g\n\n' +
    '```sh\nls\n```\n\n| h |\n|---|\n| i |\n\n---\n\n> j';
  expect(typed(text)).toEqual(readMarkdown(text)?.map(({ block }) => block));
});

test('what is too much to draw is not read', () => {
  expect(typed(`${'> '.repeat(60)}a`)).toBeUndefined();
  const wide = `${'|a'.repeat(3000)}|\n${'|-'.repeat(3000)}|\n${'a\n'.repeat(3000)}`;
  expect(typed(wide)).toBeUndefined();
});

test.each([
  ...hostileTexts,
  ['dashes', 'a\n---\n'],
  ['code in many lines', '`a\n`'],
  ['lines that are indented', `a\n${' '.repeat(38)}`],
  ['quotes that are indented', '> a\n>    b\n\n'],
  ['things to do', '- [ ] a\n      b\n'],
  ['lines of a log', '12:00:01 [info] a_b: *done* in 3ms <x> ~ 5%\n'],
])('200,000 letters do not hold up the page: %s', { timeout: 10_000 }, (_name, piece) => {
  const start = performance.now();
  typed(`:  \n${piece.repeat(200_000 / piece.length)})é.\\|)`);
  typed(`\`\n${piece.repeat(200_000 / piece.length)}\n\``);
  typed(`a\n${' '.repeat(200_000)}b`);
  expect(performance.now() - start).toBeLessThan(2000);
});

// What reading it takes, and whether it is read at all.
const costs = (text: string, by: 'agent' | 'person'): { looked: number; isRead: boolean } => {
  let looked = 0;
  const { look, ...others } = readLimits('whole');
  const counted = (letters: number): void => {
    looked += letters;
    look(letters);
  };
  return { isRead: readMarkdown(text, { ...others, look: counted }, by) !== undefined, looked };
};

test('a long log costs no more to read than one from an agent, and is given up at the same place', () => {
  const row = '12:00:01 [info] a_b: *done* in 3ms <x> 5%\n';
  for (const [rows, isRead] of [
    [200, true],
    [20_000, false],
  ] as const) {
    const [its, mine] = [costs(row.repeat(rows), 'agent'), costs(row.repeat(rows), 'person')];
    expect([its.isRead, mine.isRead]).toEqual([isRead, isRead]);
    expect(mine.looked).toBeLessThanOrEqual(its.looked);
  }
});
