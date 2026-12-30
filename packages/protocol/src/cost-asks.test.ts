import { expect, test } from 'vitest';

import { costAsks } from './cost-asks.ts';

const isCost = costAsks.results['session.cost'];

test('a cost that is not known is said, and never left out', () => {
  expect(isCost({ dollars: null, unpriced: ['small'] })).toBe(true);
  expect(isCost({ dollars: 0, unpriced: [] })).toBe(true);
  expect(isCost({ dollars: 1, unpriced: [], partial: true })).toBe(true);
  expect(isCost({ unpriced: ['small'] })).toBe(false);
  expect(isCost({ dollars: 1 })).toBe(false);
});

test('a cost is asked of one session', () => {
  const isAsked = costAsks.params['session.cost'];
  expect(isAsked({ session: 'boxA-boxA_boxA-boxA_01-s1' })).toBe(true);
  expect(isAsked({ session: 'boxA' })).toBe(false);
});
