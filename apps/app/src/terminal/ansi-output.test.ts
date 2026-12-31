import { expect, test } from 'vitest';

import type { AnsiOutput } from './ansi-output.ts';
import { ansiOutput } from './ansi-output.ts';
import { ansiStyle } from './ansi-style.ts';

const esc = '\u{1B}';
const read = (...texts: string[]): AnsiOutput =>
  texts.reduce((output, text) => ansiOutput.add(output, text), ansiOutput.empty);
const words = (...texts: string[]): string => ansiOutput.words(read(...texts));
const look = (...texts: string[]): unknown[] => {
  const { blocks, open } = read(...texts);
  return [...blocks, open].flat().map(({ text, style }) => [text, ansiStyle.css(style)]);
};

test('letters look as the codes before them say, until these are taken back', () => {
  expect(look(`a${esc}[1;31mb${esc}[22mc${esc}[0md${esc}[mе`)).toEqual([
    ['a', undefined],
    ['b', { color: 'var(--ansi-1)', fontWeight: 'bold' }],
    ['c', { color: 'var(--ansi-1)' }],
    ['dе', undefined],
  ]);
  expect(look(`${esc}[2;3;4;97;104mx`)).toEqual([
    [
      'x',
      {
        color: 'var(--ansi-15)',
        backgroundColor: 'var(--ansi-12)',
        opacity: 0.6,
        fontStyle: 'italic',
        textDecoration: 'underline',
      },
    ],
  ]);
});

test.each([
  ['38;5;9', { color: 'var(--ansi-9)' }],
  ['38;5;196', { color: 'rgb(255 0 0)' }],
  ['48;5;255', { backgroundColor: 'rgb(238 238 238)' }],
  ['38;2;1;2;3;4', { color: 'rgb(1 2 3)', textDecoration: 'underline' }],
  ['7', { color: 'var(--bg)', backgroundColor: 'var(--fg)' }],
  ['32;7', { color: 'var(--bg)', backgroundColor: 'var(--ansi-2)' }],
  ['38;9', undefined],
  ['99', undefined],
])('the code %s has its colours', (code, style) => {
  expect(look(`${esc}[${code}mx`)).toEqual([['x', style]]);
});

test('of a code with very many numbers only the first count', () => {
  expect(look(`${esc}[${'1;'.repeat(63)}31mx`)).toEqual([
    ['x', { color: 'var(--ansi-1)', fontWeight: 'bold' }],
  ]);
  expect(look(`${esc}[${'1;'.repeat(100_000)}31mx`)).toEqual([['x', { fontWeight: 'bold' }]]);
});

test('a code works wherever it is cut in two, and stays out of the text', () => {
  const text = `a${esc}[31mb${esc}]8;;https://example.invalid\u0007c${esc}(Bd`;
  const cuts = Array.from({ length: text.length }, (_, at) => [text.slice(0, at), text.slice(at)]);
  const whole = look(text);
  expect(whole).toEqual([
    ['a', undefined],
    ['bcd', { color: 'var(--ansi-1)' }],
  ]);
  for (const cut of cuts) expect(look(...cut)).toEqual(whole);
});

test('all other codes are dropped, and nothing of them is shown', () => {
  expect(
    words(`a${esc}[2K${esc}[?25l${esc}[10;5Hb${esc}]0;title${esc}\\c${esc}7d\u0000\b\u009Be`),
  ).toBe('abcde');
  expect(words(`<b>&amp;${esc}[1m</b>`)).toBe('<b>&amp;</b>');
});

test('a progress bar writes over its line, wherever it is cut, and the end of a line does not', () => {
  expect(words('one\n10 %\r', '20 %', '\r', '100 %\ntwo')).toBe('one\n100 %\ntwo');
  expect(words('a\r\nb\r', '\nc')).toBe('a\nb\nc');
});

test('what was complete before is not made again', () => {
  const before = read(`${'line\n'.repeat(2000)}open`);
  const after = ansiOutput.add(before, ' still\nand more');
  expect(after.blocks[0]).toBe(before.blocks[0]);
  expect(ansiOutput.words(after)).toBe(`${'line\n'.repeat(2000)}open still\nand more`);
});
