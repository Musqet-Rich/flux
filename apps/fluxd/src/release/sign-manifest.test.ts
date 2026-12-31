import { generateKeyPairSync } from 'node:crypto';
import { expect, test } from 'vitest';

import { madeRelease } from '../../test/made-release.ts';
import { ReleaseError } from './release-error.ts';
import { releaseLimits } from './release-limits.ts';
import { signManifest } from './sign-manifest.ts';

const { bytesOf, testKey } = madeRelease;

test('is one line of base64, as long as a box will read', () => {
  const signature = signManifest(bytesOf('{}'), testKey().key);
  expect(new TextDecoder().decode(signature)).toMatch(/^[A-Za-z0-9+/]{86}==\n$/u);
  expect(signature).toHaveLength(releaseLimits.signature);
});

test('signs with an Ed25519 key only', () => {
  const { privateKey } = generateKeyPairSync('ed448');
  expect(() => signManifest(bytesOf('{}'), privateKey)).toThrow(ReleaseError);
});
