import { expect, test } from 'vitest';

import { releaseVersion } from './release-version.ts';

const { read, compare, whyNotFollow } = releaseVersion;

test('reads a release and a candidate', () => {
  expect(read('3.0.0')).toEqual({ major: 3, minor: 0, patch: 0 });
  expect(read('3.12.4-rc.10')).toEqual({ major: 3, minor: 12, patch: 4, candidate: 10 });
  expect(read('10.0.0')).toEqual({ major: 10, minor: 0, patch: 0 });
});

test.each([
  '',
  '3',
  '3.0',
  '3.0.0.0',
  'v3.0.0',
  '03.0.0',
  '3.00.0',
  '3.0.0-rc',
  '3.0.0-rc.0',
  '3.0.0-rc.01',
  '3.0.0-RC.1',
  '3.0.0-rc.1.2',
  '3.0.0-dev.0',
  '3.0.0+1',
  '3.0.0\n',
  ' 3.0.0',
  '3.0.1234567',
  '2.0.3',
  '0.0.0',
])('is no version of a release: %j', (text) => {
  expect(read(text)).toBeUndefined();
});

test('orders by number, with a release after its candidates', () => {
  const inOrder = [
    '3.0.0-rc.1',
    '3.0.0-rc.9',
    '3.0.0-rc.10',
    '3.0.0',
    '3.0.1-rc.1',
    '3.0.1',
    '3.0.10',
    '3.1.0',
    '3.10.0',
    '4.0.0',
  ];
  const versions = inOrder.map((text) => read(text)).filter((one) => one !== undefined);
  expect(versions).toHaveLength(inOrder.length);
  for (const [at, one] of versions.entries()) {
    for (const [other, two] of versions.entries()) {
      expect(Math.sign(compare(one, two))).toBe(Math.sign(at - other));
    }
  }
});

test.each([
  ['3.0.0-rc.2', '3.0.0-rc.1'],
  ['3.0.0-rc.10', '3.0.0-rc.9'],
  ['3.0.0', '3.0.0-rc.4'],
  ['3.1.0', '3.0.0-rc.4'],
  ['3.0.1', '3.0.0'],
])('%s may follow %s', (offered, running) => {
  expect(whyNotFollow(offered, running)).toBeUndefined();
});

test.each([
  ['the same', '3.0.0-rc.1', '3.0.0-rc.1', 'not newer'],
  ['the same release', '3.0.0', '3.0.0', 'not newer'],
  ['an older candidate', '3.0.0-rc.1', '3.0.0-rc.2', 'not newer'],
  ['an older release', '3.0.0', '3.0.1', 'not newer'],
  ['a candidate after its release', '3.0.0-rc.9', '3.0.0', 'not newer'],
  ['an older major version', '3.9.0', '4.0.0', 'not newer'],
  ['the next major version', '4.0.0', '3.9.0', 'another major version'],
  ['the next major version, from a candidate', '4.0.0', '3.0.0-rc.4', 'another major version'],
  ['a candidate of the next major version', '4.0.0-rc.1', '3.0.0', 'another major version'],
  ['a much later major version', '10.0.0', '3.0.0', 'another major version'],
  ['a candidate for a released box', '3.1.0-rc.1', '3.0.0', 'is a candidate'],
  ['a candidate of another line', '3.1.0-rc.1', '3.0.0-rc.4', 'for another release'],
  ['what is no version', 'latest', '3.0.0-rc.1', 'not a version'],
  ['anything for a build from a checkout', '3.0.0', '3.0.0-dev.0', 'is not a release'],
])('nobody goes on to %s', (_, offered, running, why) => {
  expect(whyNotFollow(offered, running)).toContain(why);
});
