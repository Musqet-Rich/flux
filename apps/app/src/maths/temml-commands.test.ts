import { expect, test } from 'vitest';

import { temmlNames } from '../../test/temml-names.ts';
import { temmlTree } from '../../test/temml-tree.ts';
import { makeMaths } from './make-maths.ts';
import { mathsCost } from './maths-cost.ts';
import type { MathsNode } from './maths-node.ts';

// Every command and environment of Temml. If one of these changes with a new version, it makes something
// that we do not know: look at it and put it on a list, or let it be text.

const { commands, environments } = temmlNames;
const { isRead, countIn } = temmlTree;

const around: [string, string][] = [
  ['{', '}'],
  ['{x}{', '}'],
  ['{', '}{x}'],
  ['[x]{', '}'],
  ['(', ')'],
  ['{x}{x}{', '}'],
  ['{x}{', '}{x}'],
  ['{1em}{', '}'],
  ['{red}{', '}'],
  ['{x}{x}{x}{', '}'],
  [' ', ''],
];
const formsOf = (name: string): string[] => [
  ...around.map(([a, b]) => `${name}${a}xy${b}`),
  name,
  `\\text{${name}}`,
];
const isDrawn = (tex: string): boolean => makeMaths(tex, true) !== undefined;

const nodesOf = (node: MathsNode | string | undefined): MathsNode[] =>
  typeof node === 'object' ? [node, ...node.children.flatMap((one) => nodesOf(one))] : [];

// Read by Temml, and drawn in none of its forms.
const isLeftOut = (forms: readonly string[]): boolean => {
  const read = forms.filter((tex) => isRead(tex));
  return read.length > 0 && read.every((tex) => !isDrawn(tex));
};
const leftOut = [
  '@not angl angln bcancel cancelto clap coh eqref equilibriumLeft equilibriumRight fcolorbox incoh',
  'leftmodels llap longdiv lower mathclap mathllap mathrlap phase raise raisebox ref reflectbox rlap',
  'sout textcircled xcancel',
].join(' ');

test('what Temml reads is drawn, but for these', { timeout: 30_000 }, () => {
  expect(commands.length).toBeGreaterThan(1000);
  const text = commands.filter((name) => isLeftOut(formsOf(name)));
  expect(text.map((name) => name.slice(1)).toSorted()).toEqual(leftOut.split(' '));
  const grids = environments.map((name) => `\\begin{${name}}a&b\\\\c&d\\end{${name}}`);
  expect(grids.filter((tex) => isLeftOut([tex]))).toEqual([]);
});

test('no element has anything but what is on our lists', { timeout: 30_000 }, () => {
  const all = commands
    .flatMap((name) => formsOf(name))
    .flatMap((tex) => nodesOf(makeMaths(tex, true)));
  const attributes = new Set(all.flatMap((node) => Object.keys(node.attributes)));
  const words = new Set(all.flatMap((node) => node.words));
  expect([...attributes].toSorted()).toEqual(
    (
      'accent accentunder depth display displaystyle fence form height largeop linethickness lspace ' +
      'mathsize mathvariant maxsize minsize movablelimits rspace scriptlevel separator stretchy ' +
      'symmetric voffset width'
    ).split(' '),
  );
  expect([...words].toSorted().join(' ')).toBe(
    'bold boxed cancel close-left close-right italic rule',
  );
});

// A command that puts its argument in twice makes thousands of elements once it is in itself twelve times.
test('no command copies what is in it, unless it is refused', { timeout: 30_000 }, () => {
  const mark = '\\text{ж}';
  const places: [string, string][] = [
    ['', ''],
    ['x^{', '}'],
    ['\\frac{', '}{x}'],
    ['\\begin{matrix}', '\\end{matrix}'],
  ];
  const copying = commands.filter((name) =>
    places.some(([before, after]) =>
      around.some(([a, b]) => countIn(`${before}${name}${a}${mark}${b}${after}`, 'ж').letters > 1),
    ),
  );
  expect(copying.length).toBeGreaterThan(3);
  expect(copying.filter((name) => mathsCost(`${name}{x}`) !== undefined)).toEqual([]);
});

// One of each kind of thing that holds others.
const holders: [string, string][] = [
  ['\\frac{x}{', '}'],
  ['\\sqrt[', ']{x}'],
  ['\\left(', '\\right)'],
  ['\\text{$', '$}'],
  ['\\begin{cases}', '\\end{cases}'],
  ['\\overbrace{', '}'],
  ['\\overset{x}{', '}'],
  ['\\xrightarrow{', '}'],
  ['\\boxed{', '}'],
  ['\\mathrlap{', '}'],
  ['\\mathchoice{x}{x}{x}{', '}'],
  ['\\operatorname{', '}'],
  ['x^{', '}'],
  ['\\sum_{', '}'],
];

const deep = (all: [string, string][], times: number): number => {
  const before = all.map(([a]) => a).join('');
  const after = all
    .map(([, b]) => b)
    .toReversed()
    .join('');
  return countIn(`${before.repeat(times)}x${after.repeat(times)}`, 'x').things;
};

test('three kinds in one another grow in a straight line', { timeout: 30_000 }, () => {
  const mixes = holders.flatMap((a) => holders.flatMap((b) => holders.map((c) => [a, b, c])));
  expect(mixes.filter((mix) => deep(mix, 4) > 2.5 * deep(mix, 2) + 10)).toEqual([]);
});
