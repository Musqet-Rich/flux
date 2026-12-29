import { expect, test } from 'vitest';

import { trials } from '../../test/trials.ts';
import { makeKey } from './make-key.ts';
import { storedPair } from './stored-pair.ts';

test('a pair is only one if what it was wrapped with can unwrap it, and cannot be copied', async () => {
  const { stored } = await makeKey(trials.loses);
  expect(storedPair.isStored(stored)).toBe(true);
  const withKey = async (canCopy: boolean, use: KeyUsage): Promise<unknown> => {
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, canCopy, [use]);
    return { ...stored, wrapped: { ...stored.wrapped, key } };
  };
  expect(storedPair.isStored(await withKey(false, 'unwrapKey'))).toBe(true);
  expect(storedPair.isStored(await withKey(false, 'wrapKey'))).toBe(false);
  expect(storedPair.isStored(await withKey(true, 'unwrapKey'))).toBe(false);
});
