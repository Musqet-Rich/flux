import { expect, test } from 'vitest';

import { mathsTexts } from '../../test/maths-texts.ts';
import { lineMaths } from './line-maths.ts';
import { makeMaths } from './make-maths.ts';
import type { MathsNode } from './maths-node.ts';

const r = String.raw;

const nodesOf = (node: MathsNode | undefined): MathsNode[] =>
  node === undefined
    ? []
    : [node, ...node.children.flatMap((one) => (typeof one === 'string' ? [] : nodesOf(one)))];
const wordsOf = (tex: string): string =>
  nodesOf(makeMaths(tex, true))
    .flatMap(({ words }) => words)
    .join(' ');
// The formula that is all of a line.
const formulasIn = (texts: readonly string[]): { tex: string }[] =>
  texts.flatMap((text) => lineMaths(text, '') ?? []);
// Those that are not drawn.
const notDrawn = (all: readonly { tex: string }[]): string[] =>
  all.map(({ tex }) => tex).filter((tex) => makeMaths(tex, false) === undefined);
const textOf = (node: MathsNode | undefined): string =>
  (node?.children ?? []).map((one) => (typeof one === 'string' ? one : textOf(one))).join('');

test('a formula is elements of ours with its letters in them', () => {
  const made = makeMaths(r`\frac{a}{2}`, false);
  expect(nodesOf(made).map(({ name }) => name)).toEqual(['math', 'mfrac', 'mi', 'mn']);
  expect(textOf(made)).toBe('a2');
  expect(made?.attributes).toEqual({});
  expect(makeMaths('x', true)?.attributes).toEqual({ display: 'block' });
});

test.each([
  r`e^{i\pi}+1=0`,
  r`\frac{-b\pm\sqrt{b^2-4ac}}{2a}`,
  r`\int_{-\infty}^{\infty}e^{-x^2}\,dx`,
  r`\begin{pmatrix}a&b\\c&d\end{pmatrix}`,
  r`\begin{pmatrix}1&2&3\\4\end{pmatrix}`,
  r`\begin{aligned}a&=b&c\\d\end{aligned}`,
  r`\begin{align*}a&=b\end{align*}`,
  r`\begin{cases}1&x>0\\0&\text{otherwise}\end{cases}`,
  r`\hat y=\operatorname{softmax}(Wx+b)`,
  r`\mathbb R,\mathcal L,\mathfrak g,\mathbf E,\mathscr F,\mathrm{d}`,
  r`\overbrace{a+b}^{n}\underbrace{a+b}_{n}`,
  r`\sqrt[3]{x}\overrightarrow{AB}\vec v\cdot\bar w`,
  r`f''(x)\equiv b\pmod n`,
  r`\operatorname*{arg\,max}_\theta\iint\!\!f`,
  r`\color{red}{x}\textcolor{red}{x}\colorbox{red}{x}`,
  r`\tag{1}x=1`,
  r`\not\in\not=\notin`,
  r`\text{é ü}`,
])('draws %s', (tex) => {
  expect(makeMaths(tex, true)).toBeDefined();
});

test.each([
  [r`\begin{array}{|c|c|}\hline a&b\\\hline\end{array}`, 'left-solid'],
  [r`\begin{array}{c:c}a&b\end{array}`, 'right-dashed'],
  [r`\begin{array}{c||c}a&b\end{array}`, 'right-double'],
  [r`\begin{array}{c}a\\\hline b\end{array}`, 'bottom-solid'],
  [r`\begin{array}{c}\hline a\end{array}`, 'top-solid'],
  [r`\begin{aligned}a&=b\end{aligned}`, 'close-right right close-left'],
  [r`\begin{cases}a&b\end{cases}`, 'far-left'],
  [r`\begin{cases}a&b\end{cases}`, 'left'],
  [r`\boxed{x}`, 'boxed'],
  [r`\fbox{x}`, 'boxed'],
  [r`\cancel{x}`, 'cancel'],
  [r`\rule{1em}{1pt}`, 'rule'],
  [r`\pmb x`, 'bold'],
])('%s has what it says: %s', (tex, words) => {
  expect(wordsOf(tex)).toContain(words);
});

// It would lie over the words beside it or over another line, or be cut off.
test.each([
  r`\mathrlap{\rule{10em}{1em}}`,
  r`\mathrlap{\text{free of charge}}`,
  r`1\mathrlap{0}8`,
  r`\rlap{x}`,
  r`\mathrlap{\phantom{x}y}`,
  r`x\raisebox{2em}{\text{RAISED}}`,
  r`x\raisebox{-1.5em}{x}`,
  r`\raisebox{0.31em}{x}`,
  r`\raisebox{11em}{x}`,
  r`\raise 1em {x}`,
  r`\lower 1em {x}`,
  r`\raise0.2em{\raise0.2em{x}}`,
  r`\raise0.2em{\frac{\raise0.2em{x}}{y}}`,
  r`\smash{\rule{6em}{5em}}`,
  r`\smash{\frac{\frac{a}{b}}{\frac{c}{d}}}`,
  r`\smash[b]{x}`,
  r`\smash[t]{x}`,
])('does not draw %s, which leaves its place', (tex) => {
  expect(makeMaths(tex, false)).toBeUndefined();
});

test.each([
  r`\phantom{\text{but never delete it}}`,
  r`\phantom{\text{5000}}`,
  r`\phantom{5000}`,
  r`\phantom{5}\phantom{0}\phantom{0}\phantom{0}`,
  r`x = \phantom{-5000}5`,
  r`\hphantom{5000}1`,
  r`\vphantom{5000}1`,
  r`\phantom{0050}1`,
  r`\phantom{NOT}`,
  r`\phantom{n o t}`,
  r`\phantom{n\,o{}t}`,
  r`\phantom{\mathrm{not}}`,
  r`\phantom{\mathbf{NOT}}`,
  r`\phantom{\mathbb{NOT}}`,
  r`\phantom{\operatorname{not}}`,
  r`\phantom{\operatorname{n}\operatorname{o}}`,
  r`\phantom{n}\phantom{o}\phantom{t}`,
  r`\phantom{n}{\color{red}\phantom{o}}`,
  r`\phantom{\begin{matrix}n&o&t\end{matrix}}`,
  r`\phantom{\frac{not}{x}}`,
  r`\phantom{x^{not}}`,
  r`\hphantom{NOT}`,
  r`\vphantom{NOT}y`,
  r`\vphantom{\text{not}}y`,
  r`\begin{array}{c}\phantom{not}\end{array}`,
])('does not draw %s, which hides words', (tex) => {
  expect(makeMaths(tex, false)).toBeUndefined();
});

test.each([
  r`\phantom{-}1`,
  r`\phantom{00}5`,
  r`\phantom{000}1`,
  r`\phantom{5}x`,
  r`\phantom{+2}x`,
  r`\phantom{x^2+3}y`,
  r`\begin{aligned}a&=b\\&\phantom{=}+c\end{aligned}`,
  r`\left.\vphantom{\frac{1}{2}}x\right|_0`,
  r`\phantom{f(x)=}y`,
  r`\phantom{\ }x`,
  r`\hphantom{x}y`,
  r`\vphantom{\frac{a}{b}}y`,
  r`\vphantom{\int_a^b}y`,
  r`\vphantom{\begin{matrix}a\\b\end{matrix}}y`,
  r`\vphantom{x_i}y`,
  r`\phantom{x}y\phantom{z}`,
  r`\mathstrut x`,
  r`\surd`,
  r`\TeX`,
  r`\raisebox{0.3em}{x}\raisebox{-0.3em}{x}`,
])('draws %s, where nothing is lost', (tex) => {
  expect(makeMaths(tex, false)).toBeDefined();
});

// What is drawn without it would say something else.
test.each([
  r`\partial\!\!\!/`,
  r`=\!\!\!\!/`,
  r`{\partial}{\!}{\!}{\!}/`,
  r`\hspace{-3em}x`,
  r`\bcancel{x}`,
  r`\sout{x}`,
  r`\mathclap{abc}`,
  r`\reflectbox{x}`,
  r`\ref{a}`,
  r`\href{https://example.invalid}{x}`,
  r`\includegraphics{x}`,
  r`\class{a}{x}`,
  r`\begin{CD}A@>a>>B\end{CD}`,
  r`\char"202E x`,
  '\\text{a\u202Eb}',
  '\\text{a\u200Bb}',
  'a\u2066b',
  '\\text{\u3164}',
  r`\nosuchcommand`,
  r`\frac{a}`,
  '{'.repeat(3000),
])('does not draw %j', (tex) => {
  expect(makeMaths(tex, true)).toBeUndefined();
});

test('what only looks like a command is not drawn', () => {
  const found = formulasIn(mathsTexts.noCommand);
  expect(found.map(({ tex }) => tex)).toEqual([r`\d\{3\}`, r`HOME\bin`]);
  expect(notDrawn(found)).toHaveLength(2);
});

test('every line of maths of the table is drawn', () => {
  const inLines = formulasIn(mathsTexts.hasMaths);
  expect(inLines.length).toBeGreaterThan(40);
  expect(notDrawn(inLines)).toEqual([]);
});
