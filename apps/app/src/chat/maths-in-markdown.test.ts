import { expect, test } from 'vitest';

import { mathsTexts } from '../../test/maths-texts.ts';
import type { Block, Writer } from './markdown-tree.ts';
import { readLimits } from './read-limits.ts';
import { readMarkdown } from './read-markdown.ts';

const { staysText, hasMaths } = mathsTexts;
const r = String.raw;
const both: Writer[] = ['agent', 'person'];

const read = (text: string, by: Writer = 'agent'): Block[] | undefined =>
  readMarkdown(text, readLimits('whole'), by)?.map(({ block }) => block);
const writing = (text: string): Block[] | undefined =>
  readMarkdown(text, readLimits('writing'))?.map(({ block }) => block);
const plain = (text: string): object => ({ kind: 'words', inside: [{ kind: 'text', text }] });
const formula = (tex: string): object => expect.objectContaining({ kind: 'maths', tex }) as object;
// The formulas of a text, wherever they are in it.
const formulas = (text: string, by: Writer = 'agent'): string[] => {
  const found: string[] = [];
  const look = (_key: string, value: unknown): unknown => {
    const one = value as { kind?: unknown; tex?: unknown } | null;
    found.push(...(one?.kind === 'maths' ? [String(one.tex)] : []));
    return value;
  };
  JSON.stringify(read(text, by), look);
  return found;
};

test.each(both)('prices, shells, patterns and code stay text, written by the %s', (by) => {
  expect(staysText.filter((text) => formulas(text, by).length > 0)).toEqual([]);
});

test.each(both)('maths is found, written by the %s', (by) => {
  expect(hasMaths.filter((text) => formulas(text, by).length === 0)).toEqual([]);
});

test('a formula keeps what was written, and what is beside it is formatted', () => {
  expect(read('**a** is $x_1*y_1$, or `$z$`')).toEqual([
    {
      kind: 'words',
      inside: [
        { kind: 'strong', inside: [{ kind: 'text', text: 'a' }] },
        { kind: 'text', text: ' is ' },
        { kind: 'maths', tex: 'x_1*y_1', raw: '$x_1*y_1$' },
        { kind: 'text', text: ', or ' },
        { kind: 'code', text: '$z$' },
      ],
    },
  ]);
  expect(formulas('| a | b |\n|---|---|\n| $x$ | **$y$** |\n\n# $z$')).toEqual(['x', 'y', 'z']);
  expect(formulas('[so $x$](https://example.invalid/)')).toEqual(['x']);
});

const marks: [string, string][] = [
  ['$$', '$$'],
  [r`\[`, r`\]`],
];

test.each(marks)('a formula in lines of its own, with %s', (a, b) => {
  const one = (inside: string): unknown => read(`So:\n${a}\n${inside}\n${b}\nand on`);
  const around = (tex: string): object[] => [plain('So:'), formula(tex), plain('and on')];
  expect(one('x = 1')).toEqual(around('x = 1'));
  // These would be a list, two kinds of heading and a line across.
  expect(one('x\n- b')).toEqual(around('x\n- b'));
  expect(one('x\n=\ny')).toEqual(around('x\n=\ny'));
  expect(one('x\n---')).toEqual(around('x\n---'));
  expect(one('x\n# y')).toEqual(around('x\n# y'));
  expect(read(`So:\n${a} x = 1 ${b}\nmore`)).toHaveLength(3);
  expect(read(`- So:\n  ${a}\n  x\n  - b\n  ${b}\n- next`)).toMatchObject([
    { kind: 'list', items: [[plain('So:'), { tex: 'x\n- b' }], [plain('next')]] },
  ]);
  expect(read(`> So:\n> ${a}\n> x\n> =\n> c\n> ${b}\n\nafter`)).toMatchObject([
    { kind: 'quote', inside: [plain('So:'), { tex: 'x\n=\nc' }] },
    plain('after'),
  ]);
});

test.each(marks)('what is no formula in lines of its own, with %s', (a, b) => {
  expect(formulas(`\`\`\`\n${a}\nx\n${b}\n\`\`\``)).toEqual([]);
  expect(formulas(`a\n\n    ${a}x${b}`)).toEqual([]);
  // It does not go over an empty line.
  expect(formulas(`${a}\nx\n\ny\n${b}`)).toEqual([]);
  // A heading stays one, and words stay one paragraph.
  expect(read(`Title\n===\n\n${a}x + 1${b}`)).toMatchObject([
    { kind: 'heading' },
    { kind: 'maths' },
  ]);
  expect(read(`a\n${a} some words of text ${b}\nb`)).toHaveLength(1);
});

test('a formula that is being written is plain text to its end', () => {
  const half = '$$\nx\n- b\n# c';
  expect(writing(half)).toEqual([plain(half)]);
  expect(writing(`So:\n${half}`)).toEqual([plain('So:'), plain(half)]);
  expect(writing(`- So:\n  $$\n  x\n  - b`)).toMatchObject([
    { items: [[plain('So:'), plain('$$\nx\n- b')]] },
  ]);
  expect(writing(`${half}\n$$`)).toEqual([formula('x\n- b\n# c')]);
  expect(writing('\\[\nx\n- b')).toEqual([plain('\\[\nx\n- b')]);
  // No formula goes over an empty line, and none begins in code.
  expect(writing('$$\n- b\n\nc')).toMatchObject([{}, { kind: 'list' }, {}]);
  expect(writing('```\n$$\n- b')).toMatchObject([{ kind: 'code' }]);
  // Once all is there it is what Markdown makes of it.
  expect(read(half)).toMatchObject([{}, { kind: 'list' }, { kind: 'heading' }]);
});

test('with too much maths the rest keeps its formatting', () => {
  const sum = `$${Array.from({ length: 120 }, () => 'a + b').join(' + ')}$`;
  const text = `# One\n\n${`${sum}\n\n- **b**\n\n`.repeat(21)}\`\`\`\nc\n\`\`\``;
  const blocks = read(text);
  expect(text.length).toBeGreaterThan(15_000);
  // Each costs 2,881 of the 20,000.
  expect(formulas(text)).toHaveLength(6);
  expect(blocks).toHaveLength(44);
  expect(blocks?.[41]).toEqual(plain(sum));
  expect(blocks?.[42]).toMatchObject({ kind: 'list', items: [[{ inside: [{ kind: 'strong' }] }]] });
  expect(blocks?.[43]).toMatchObject({ kind: 'code' });
});

test('a formula that is too much is text, and those after it are not', () => {
  const wide = `$$\\begin{matrix}${'&'.repeat(980)}${'\\\\'.repeat(480)}\\end{matrix} x$$`;
  const deep = `$x${'{'.repeat(31)}a${'}'.repeat(31)}$`;
  for (const one of [wide, deep, r`$\def\a{x}\a$`, `$x ${'+ x '.repeat(600)}+ x$`]) {
    expect(formulas(`${one}\n\n$y$`)).toEqual(['y']);
  }
  expect(read(wide)).toEqual([plain(wide)]);
  expect(read(deep)).toEqual([plain(deep)]);
});

test.each([
  '$$\n',
  'a\n$$ x\n',
  '\\[\n',
  '$$\nx\n$$\n',
  '- $$\n',
  '> $$\n',
  '$a',
  '$x$ ',
  '\\(a\\) ',
  '\\(a',
  'a\n\n\\[\n',
  '$',
  '\\(',
  `$${'a'.repeat(1900)} \\alpha$ `,
  `$${'f('.repeat(900)}$ `,
  `$${'P(a|b)'.repeat(300)}$ `,
  `$P(${'a'.repeat(900)}|${' '.repeat(900)})$ `,
  `$$x$$${' '.repeat(3000)}a\n`,
])('200,000 letters with many marks do not hold up the page: %j', { timeout: 10_000 }, (piece) => {
  const text = piece.repeat(200_000 / piece.length);
  const start = performance.now();
  read(text);
  writing(text);
  expect(performance.now() - start).toBeLessThan(2000);
});
