import { semver } from '@flux/protocol';
import { expect, test } from 'vitest';

import { whatsNew } from './whats-new.ts';

// The source's own rules (whats-new.ts, ADR 0051), so a slip fails the gate rather than a release.

const versions = whatsNew.map((section) => section.version);
const released = versions.filter((version) => version !== 'Unreleased');

test('Unreleased, if there, comes first and once, and every other section is a version', () => {
  expect(versions.indexOf('Unreleased')).toBeLessThanOrEqual(0);
  expect(versions.filter((version) => version === 'Unreleased').length).toBeLessThanOrEqual(1);
  expect(released.filter((version) => !semver.isValid(version))).toEqual([]);
});

test('versions run newest first, each once', () => {
  const pairs = released.slice(1).map((older, i) => ({ newer: released[i] as string, older }));
  expect(pairs.filter((pair) => !semver.isNewer(pair.newer, pair.older))).toEqual([]);
});

test('every section has bullets, short and plain, with no em-dash', () => {
  const bullets = whatsNew.flatMap((section) => section.bullets);
  expect(whatsNew.filter((section) => section.bullets.length === 0)).toEqual([]);
  expect(bullets.filter((bullet) => bullet.includes('—'))).toEqual([]);
  expect(bullets.filter((bullet) => bullet.length > 240)).toEqual([]);
});
