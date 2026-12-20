import { expect, test } from 'vitest';

import { pwaSample } from './pwa-sample.ts';

const sample = {
  level: 'ok',
  cause: 'interval',
  domNodes: 900,
  eventsPerSecond: 0.5,
  messages: 40,
};

test('accepts a sample with or without the optional signals', () => {
  expect(pwaSample.is(sample)).toBe(true);
  expect(pwaSample.is({ ...sample, level: 'red', cause: 'change', lagMs: 120, heapMb: 64.5 })).toBe(
    true,
  );
  expect(pwaSample.levels).toEqual(['ok', 'amber', 'red']);
});

test.each([
  ['a level it does not know', { ...sample, level: 'green' }],
  ['a cause it does not know', { ...sample, cause: 'boot' }],
  ['a negative lag', { ...sample, lagMs: -1 }],
  ['a null heap (blank is absent)', { ...sample, heapMb: null }],
  ['a fractional node count', { ...sample, domNodes: 1.5 }],
  ['a missing rate', { level: 'ok', cause: 'interval', domNodes: 1, messages: 1 }],
  ['an infinite rate', { ...sample, eventsPerSecond: Infinity }],
  ['a negative message count', { ...sample, messages: -1 }],
  ['not a record', [sample]],
])('rejects %s', (_what, value) => {
  expect(pwaSample.is(value)).toBe(false);
});
