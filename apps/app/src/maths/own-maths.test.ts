import type { TemmlNode } from 'temml/temml.js';
import { expect, test } from 'vitest';

import { ownMaths } from './own-maths.ts';

// More than Temml makes of what `mathsCost` lets through, so these are made by hand.
const flat = (things: number): TemmlNode => ({
  type: 'math',
  children: Array.from({ length: things - 1 }, () => ({ type: 'mrow' })),
});
const deep = (things: number): TemmlNode => {
  let node: TemmlNode = { type: 'math' };
  for (let at = 1; at < things; at += 1) node = { type: 'mrow', children: [node] };
  return node;
};

test('a formula of too many elements is not drawn', () => {
  expect(ownMaths(flat(10_000))?.children).toHaveLength(9999);
  expect(ownMaths(flat(10_001))).toBeUndefined();
});

test('nor is one that is too deep', () => {
  expect(ownMaths(deep(40))).toBeDefined();
  expect(ownMaths(deep(41))).toBeUndefined();
});
