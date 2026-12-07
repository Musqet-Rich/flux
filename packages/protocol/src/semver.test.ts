import { expect, test } from 'vitest';

import { semver } from './semver.ts';

test('isValid accepts X.Y.Z and X.Y.Z-pre, rejects the rest', () => {
  expect(semver.isValid('1.2.3')).toBe(true);
  expect(semver.isValid('0.0.0')).toBe(true);
  expect(semver.isValid('10.20.30')).toBe(true);
  expect(semver.isValid('0.0.0-dev')).toBe(true);
  expect(semver.isValid('1.2.3-rc.1')).toBe(true);
  expect(semver.isValid('1.2')).toBe(false);
  expect(semver.isValid('1.2.3.4')).toBe(false);
  expect(semver.isValid('v1.2.3')).toBe(false);
  expect(semver.isValid('1.2.x')).toBe(false);
  expect(semver.isValid('')).toBe(false);
  expect(semver.isValid('1.2.3-')).toBe(false);
});

// SemVer 2.0.0 §§ 2, 9 (friction 12(ii)): no empty identifier, no leading zero on a number.
test.each([
  ['1.2.3-rc..1', false],
  ['1.2.3-rc.', false],
  ['1.2.3-.rc', false],
  ['1.2.3-rc.01', false],
  ['01.2.3', false],
  ['1.02.3', false],
  ['1.2.03', false],
  ['1.2.3-rc.0', true],
  ['1.2.3-0a', true],
  ['1.2.3-x-y.0-1', true],
])('isValid(%s) is %s', (value, valid) => {
  expect(semver.isValid(value)).toBe(valid);
});

test('isNewer compares equal versions as not newer', () => {
  expect(semver.isNewer('1.2.3', '1.2.3')).toBe(false);
});

test('isNewer compares the major field either way', () => {
  expect(semver.isNewer('2.0.0', '1.9.9')).toBe(true);
  expect(semver.isNewer('1.9.9', '2.0.0')).toBe(false);
});

test('isNewer compares the minor field either way', () => {
  expect(semver.isNewer('1.3.0', '1.2.9')).toBe(true);
  expect(semver.isNewer('1.2.9', '1.3.0')).toBe(false);
});

test('isNewer compares the patch field either way', () => {
  expect(semver.isNewer('1.2.4', '1.2.3')).toBe(true);
  expect(semver.isNewer('1.2.3', '1.2.4')).toBe(false);
});

test('a pre-release sorts below the same core release', () => {
  expect(semver.isNewer('1.0.0', '1.0.0-dev')).toBe(true);
  expect(semver.isNewer('1.0.0-dev', '1.0.0')).toBe(false);
  expect(semver.isNewer('0.0.0', '0.0.0-dev')).toBe(true);
});

test('two pre-releases order identifier by identifier, equal ones are not newer', () => {
  expect(semver.isNewer('1.0.0-rc.2', '1.0.0-rc.1')).toBe(true);
  expect(semver.isNewer('1.0.0-rc.1', '1.0.0-rc.2')).toBe(false);
  expect(semver.isNewer('1.0.0-dev', '1.0.0-dev')).toBe(false);
});

// SemVer 2.0.0 § 11 (#249): all-digit identifiers compare as numbers and rank below the rest; with
// all shared ones equal, the shorter list is lower.
test.each([
  ['1.7.0-rc.10', '1.7.0-rc.9', true],
  ['1.7.0-rc.2', '1.7.0-rc.10', false],
  ['1.0.0-alpha.1', '1.0.0-alpha', true],
  ['1.0.0-alpha', '1.0.0-alpha.1', false],
  ['1.0.0-beta', '1.0.0-alpha.1', true],
  ['1.0.0-alpha.1', '1.0.0-beta', false],
  ['1.0.0-alpha.beta', '1.0.0-alpha.1', true],
  ['1.0.0-alpha.1', '1.0.0-alpha.beta', false],
  ['1.0.0-alpha.10.1', '1.0.0-alpha.2', true],
  ['1.0.0-alpha.2', '1.0.0-alpha.10.1', false],
  ['1.0.0-rc.90071992547409930', '1.0.0-rc.90071992547409929', true],
  ['1.0.0-rc.90071992547409929', '1.0.0-rc.90071992547409930', false],
  [`1.0.0-rc.${'9'.repeat(400)}`, `1.0.0-rc.${'9'.repeat(399)}`, true],
  ['1.0.0-rc.01', '1.0.0-rc.1', false],
  ['1.0.0-rc.1', '1.0.0-rc.01', false],
])('isNewer(%s, %s) is %s', (a, b, newer) => {
  expect(semver.isNewer(a, b)).toBe(newer);
});

test('isNewer is false when either version is invalid', () => {
  expect(semver.isNewer('nope', '1.0.0')).toBe(false);
  expect(semver.isNewer('1.0.0', 'nope')).toBe(false);
  expect(semver.isNewer('nope', 'also-nope')).toBe(false);
});

test('atLeast is inclusive of the floor and orders around it', () => {
  expect(semver.atLeast('1.0.0', '1.0.0')).toBe(true);
  expect(semver.atLeast('1.2.0', '1.0.0')).toBe(true);
  expect(semver.atLeast('0.9.9', '1.0.0')).toBe(false);
  expect(semver.atLeast('1.0.0-dev', '1.0.0')).toBe(false);
});

test('atLeast is false when either version is invalid', () => {
  expect(semver.atLeast('nope', '1.0.0')).toBe(false);
  expect(semver.atLeast('1.0.0', 'nope')).toBe(false);
});
