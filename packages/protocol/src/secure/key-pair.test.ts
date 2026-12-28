import { afterEach, expect, test, vi } from 'vitest';

import { ids } from '../ids.ts';
import { keyAgreement } from './key-agreement.ts';
import { keyPair } from './key-pair.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

test('every pair is a new one, and two pairs agree on a secret', async () => {
  const [one, two] = await Promise.all([keyPair.make(), keyPair.make()]);
  expect(ids.isKey(one.publicKey)).toBe(true);
  expect(one.publicKey).not.toBe(two.publicKey);
  expect(await keyAgreement(one.privateKey, two.publicKey)).toEqual(
    await keyAgreement(two.privateKey, one.publicKey),
  );
});

test('a private key cannot be copied out unless that was asked for', async () => {
  const pair = await keyPair.make();
  expect(pair.privateKey.extractable).toBe(false);
  await expect(keyPair.save(pair)).rejects.toMatchObject({ name: 'InvalidAccessError' });
});

test('a stored key comes back as the same pair, and can no longer be copied', async () => {
  const [pair, other] = await Promise.all([keyPair.make({ copyable: true }), keyPair.make()]);
  const again = await keyPair.load(await keyPair.save(pair));
  expect(again.publicKey).toBe(pair.publicKey);
  expect(again.privateKey.extractable).toBe(false);
  expect(await keyAgreement(again.privateKey, other.publicKey)).toEqual(
    await keyAgreement(pair.privateKey, other.publicKey),
  );
});

test('a damaged stored key is refused', async () => {
  const saved = await keyPair.save(await keyPair.make({ copyable: true }));
  await expect(keyPair.load(saved.slice(0, -1))).rejects.toMatchObject({ code: 'bad_key' });
  await expect(keyPair.load(new Uint8Array())).rejects.toMatchObject({ code: 'bad_key' });
});

test('one key instead of a pair is refused', async () => {
  const { privateKey } = await keyPair.make();
  vi.spyOn(crypto.subtle, 'generateKey').mockResolvedValue(privateKey);
  await expect(keyPair.make()).rejects.toMatchObject({ code: 'bad_key' });
});
