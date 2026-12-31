import { expect, test } from 'vitest';

import { madeRelease } from '../../test/made-release.ts';
import { readManifest, type ReleaseFile } from './read-manifest.ts';

// How it reads what is odd is held by the shared examples, in `verify-release.test.ts`.

const { bytesOf, testKey, signed, toMake } = madeRelease;

// 0xff is in no UTF-8.
const spoilt = (bytes: Uint8Array): Uint8Array =>
  bytes.map((byte) => (byte === 0x3f ? 0xff : byte));

test('reads a manifest from its bytes', () => {
  expect(readManifest(signed(testKey().key).manifest)?.version).toBe('3.0.0-rc.2');
});

test('reads nothing from bytes that are no text', () => {
  const { manifest } = signed(testKey().key);
  // The question mark stands in a field that is passed over, where it would do no harm.
  const text = new TextDecoder().decode(manifest).replace('{', '{ "later": "?",');
  expect(readManifest(bytesOf(text))).toBeDefined();
  expect(readManifest(spoilt(bytesOf(text)))).toBeUndefined();
});

const named = (name: string, size = 1): ReleaseFile => ({ name, size, sha256: 'a'.repeat(64) });

const withFiles = (files: readonly ReleaseFile[]): Uint8Array =>
  bytesOf(JSON.stringify({ ...toMake, product: 'fluxd', files }));

const many = (count: number): ReleaseFile[] => [
  named('fluxd.mjs'),
  ...Array.from({ length: count - 1 }, (_, at) => named(`more-${at}.mjs`)),
];

// These numbers are in the ADR, as every later release has to keep to them. They are written out here
// so that a change of `releaseLimits` does not pass unseen.
test.each([
  ['a file of 32 MB', [named('fluxd.mjs', 33_554_432)], [named('fluxd.mjs', 33_554_433)]],
  ['32 files', many(32), many(33)],
  [
    'a name of 64 letters',
    [named('fluxd.mjs'), named('a'.repeat(64))],
    [named('fluxd.mjs'), named('a'.repeat(65))],
  ],
])('takes %s and no more', (_, most, tooMuch) => {
  expect(readManifest(withFiles(most))?.files).toEqual(most);
  expect(readManifest(withFiles(tooMuch))).toBeUndefined();
});
