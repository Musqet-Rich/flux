import { expect, test } from 'vitest';

import { makeMaths } from './make-maths.ts';
import { mathsCost } from './maths-cost.ts';

const r = String.raw;
const grid = (columns: number, rows: number): string =>
  Array.from({ length: rows }, () => Array.from({ length: columns }, () => 'x').join('&')).join(
    r`\\`,
  );
const matrix = (inside: string): string => `\\begin{matrix}${inside}\\end{matrix}`;

test('a formula costs by its letters, or by its cells if they are more', () => {
  expect(mathsCost('x')).toBe(13);
  expect(mathsCost('x'.repeat(2000))).toBe(6010);
  expect(mathsCost(matrix(`${'&'.repeat(99)}${r`\\`.repeat(99)}`))).toBe(10_000);
  expect(mathsCost(matrix(grid(20, 20)))).toBeGreaterThan(400);
});

test('what is too long, too deep or has too many cells is too much', () => {
  expect(mathsCost('x'.repeat(2001))).toBeUndefined();
  expect(mathsCost(`${'{'.repeat(30)}x${'}'.repeat(30)}`)).toBeDefined();
  expect(mathsCost(`${'{'.repeat(31)}x${'}'.repeat(31)}`)).toBeUndefined();
  expect(mathsCost(`${r`\left(`.repeat(16)}x`)).toBeUndefined();
  expect(mathsCost('{x}'.repeat(100))).toBeDefined();
});

test.each('matrix pmatrix cases align aligned gathered split smallmatrix equation'.split(' '))(
  'a few letters that would be half a million elements are refused: %s',
  (name) => {
    const empty = '&'.repeat(980);
    expect(mathsCost(`\\begin{${name}}${empty}${r`\\`.repeat(480)}\\end{${name}}`)).toBeUndefined();
    expect(mathsCost(`\\begin{${name}}${empty}${r`\cr `.repeat(240)}`)).toBeUndefined();
    expect(mathsCost(`\\begin{${name}}${empty}${r`\newline`.repeat(100)}`)).toBeUndefined();
  },
);

test('a command is refused by its whole name', () => {
  const refused = [
    r`\def\a{x}`,
    r`\let\a=x`,
    r`\newcommand{\a}{x}`,
    r`\llap{x}`,
    r`\cancelto{0}{x}`,
  ];
  expect(refused.filter((tex) => mathsCost(tex) !== undefined)).toEqual([]);
  const others = [r`\left(x\right)`, r`\leftarrow x`, r`\longrightarrow`, r`\cancel{x}`, r`\deg x`];
  expect(others.filter((tex) => mathsCost(tex) === undefined)).toEqual([]);
});

// What the limits let through, at its worst.
test.each([
  matrix(`${'&'.repeat(99)}${r`\\`.repeat(99)}`),
  matrix(grid(20, 20)),
  `x${'\u0302'.repeat(1900)}`,
  `a${r`\hat `.repeat(380)}x`,
  `${r`\hat`.repeat(390)} x`,
  'x_{'.repeat(30) + '}'.repeat(30),
  r`\frac xy`.repeat(240),
  r`\sqrt{\sqrt{x}}`.repeat(120),
])('a formula within the limits does not hold up the page', (tex) => {
  expect(mathsCost(tex)).toBeDefined();
  const start = performance.now();
  makeMaths(tex, true);
  expect(performance.now() - start).toBeLessThan(1000);
});
