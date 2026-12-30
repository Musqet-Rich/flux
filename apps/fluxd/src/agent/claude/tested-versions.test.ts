import { expect, test } from 'vitest';

import { testedVersions } from './tested-versions.ts';

test.each([
  [testedVersions.oldest, true],
  [testedVersions.newest, true],
  ['2.1.350', true],
  ['2.1.347', false],
  // By number and not by letter, in which it would be between the two.
  ['2.1.35', false],
  ['2.1.359', false],
  ['2.0.350', false],
  ['2.2.0', false],
  ['3.0.0', false],
  ['1.9.350', false],
])('%s was tested: %s', (version, tested) => {
  expect(testedVersions.include(version)).toBe(tested);
});

test.each([
  ['2.1.9', 'older'],
  ['2.1.350', 'tested'],
  ['2.10.0', 'newer'],
  ['2.1.9-beta.1', 'older'],
  ['2.1.350-beta.1', 'other'],
  ['2.1.400-beta.1', 'newer'],
  ['nightly', 'other'],
])('%s is %s, and it says of which', (version, is) => {
  const { oldest, newest } = testedVersions;
  expect(testedVersions.standing(version)).toEqual({ oldest, newest, is });
});
