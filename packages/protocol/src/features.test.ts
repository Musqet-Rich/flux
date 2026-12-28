import { expect, test } from 'vitest';

import { features } from './features.ts';

test('features have names', () => {
  expect(features.isFeatures([])).toBe(true);
  expect(features.isFeatures(['worktree', 'a later one'])).toBe(true);
  expect(features.isFeatures('worktree')).toBe(false);
  expect(features.isFeatures([1])).toBe(false);
});

test('a command is refused if the box lacks one of them', () => {
  expect(features.meets(['b', 'c'], ['a', 'b', 'c'])).toBe(true);
  expect(features.meets(['b', 'constructor'], ['b'])).toBe(false);
  for (const none of [[], null, undefined]) expect(features.meets(none, [])).toBe(true);
});

test('needs that cannot be read are not met', () => {
  for (const needs of ['b', 5, { b: true }, [5], ['b', null], ['x'.repeat(65)]]) {
    expect(features.meets(needs, ['b'])).toBe(false);
  }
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
