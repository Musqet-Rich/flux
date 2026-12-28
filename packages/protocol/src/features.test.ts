import { expect, test } from 'vitest';

import { features } from './features.ts';

test('a command asks for features by name', () => {
  expect(features.isFeatures([])).toBe(true);
  expect(features.isFeatures(['worktree', 'a later one'])).toBe(true);
  expect(features.isFeatures('worktree')).toBe(false);
  expect(features.isFeatures([1])).toBe(false);
  expect(features.missing(['a', 'constructor', 'b'], ['b', 'c'])).toEqual(['a', 'constructor']);
  expect(features.missing([], [])).toEqual([]);
});

test('only yes requires a feature', () => {
  const name = features.requiredSetting('queue-2');
  expect(name).toBe('required/queue-2');
  expect(features.requiredBy(name, true)).toBe('queue-2');
  for (const value of [false, null, 'true', 1, { on: true }]) {
    expect(features.requiredBy(name, value)).toBeUndefined();
  }
});

test('an odd feature name is still required, and other settings require nothing', () => {
  expect(features.requiredBy('required/', true)).toBe('');
  expect(features.requiredBy('required/A b/c', true)).toBe('A b/c');
  expect(features.requiredBy('send', true)).toBeUndefined();
});
