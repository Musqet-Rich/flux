import { afterEach, expect, test, vi } from 'vitest';

import { base64url } from './base64url.ts';
import { keyAgreement } from './key-agreement.ts';
import { keyPair } from './key-pair.ts';

const hex = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(text.match(/../gu) ?? [], (byte) => Number.parseInt(byte, 16));

// What comes before the 32 bytes of an X25519 private key in PKCS #8 (RFC 8410).
const saved = (key: string): Uint8Array<ArrayBuffer> =>
  hex(`302e020100300506032b656e04220420${key}`);

afterEach(() => {
  vi.restoreAllMocks();
});

// RFC 7748, sections 5.2 and 6.1.
test.each([
  {
    name: '5.2',
    own: 'a546e36bf0527c9d3b16154b82465edd62144c0ac1fc5a18506a2244ba449ac4', // secrets-allow
    other: 'e6db6867583030db3594c1a424b15f7c726624ec26b3353b10a903a6d0ab1c4c', // secrets-allow
    secret: 'c3da55379de9c6908e94ea4df28d084f32eccf03491c71f754b4075577a28552', // secrets-allow
  },
  {
    name: '6.1, Alice',
    own: '77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a', // secrets-allow
    other: 'de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f', // secrets-allow
    secret: '4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742', // secrets-allow
  },
  {
    name: '6.1, Bob',
    own: '5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb', // secrets-allow
    other: '8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a', // secrets-allow
    secret: '4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742', // secrets-allow
  },
])('the example of RFC 7748, section $name', async ({ own, other, secret }) => {
  const { privateKey } = await keyPair.load(saved(own));
  expect(await keyAgreement(privateKey, base64url.encode(hex(other)))).toEqual(hex(secret));
});

// The points of low order, also written as numbers above the prime.
test.each([
  '0000000000000000000000000000000000000000000000000000000000000000', // secrets-allow
  '0100000000000000000000000000000000000000000000000000000000000000', // secrets-allow
  'e0eb7a7c3b41b8ae1656e3faf19fc46ada098deb9c32b1fd866205165f49b800', // secrets-allow
  '5f9c95bca3508c24b1d0b1559c83ef5b04445cc4581c8e86d8224eddd09f1157', // secrets-allow
  'ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f', // secrets-allow
  'edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f', // secrets-allow
  'eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f', // secrets-allow
])('a public key of low order is refused: %s', async (other) => {
  const { privateKey } = await keyPair.make();
  await expect(keyAgreement(privateKey, base64url.encode(hex(other)))).rejects.toMatchObject({
    code: 'weak_key',
  });
});

test('an all-zero secret is refused also where the platform lets it through', async () => {
  const [own, other] = await Promise.all([keyPair.make(), keyPair.make()]);
  vi.spyOn(crypto.subtle, 'deriveBits').mockResolvedValue(new ArrayBuffer(32));
  await expect(keyAgreement(own.privateKey, other.publicKey)).rejects.toMatchObject({
    code: 'weak_key',
  });
});

// Firefox does this.
test('a key that the platform refuses to read is of low order', async () => {
  const [own, other] = await Promise.all([keyPair.make(), keyPair.make()]);
  vi.spyOn(crypto.subtle, 'importKey').mockRejectedValue(new DOMException('', 'DataError'));
  await expect(keyAgreement(own.privateKey, other.publicKey)).rejects.toMatchObject({
    code: 'weak_key',
  });
});

test.each([0, 15, 31])('a secret is good if only byte %i is not zero', async (at) => {
  const [own, other] = await Promise.all([keyPair.make(), keyPair.make()]);
  const secret = new Uint8Array(32);
  secret[at] = 1;
  vi.spyOn(crypto.subtle, 'deriveBits').mockResolvedValue(secret.buffer);
  expect(await keyAgreement(own.privateKey, other.publicKey)).toEqual(secret);
});

test('what is no key is refused', async () => {
  const { privateKey } = await keyPair.make();
  await expect(keyAgreement(privateKey, 'AAAA')).rejects.toMatchObject({ code: 'bad_key' });
});

test('a private key that may not be used for this is a fault of ours, not a weak key', async () => {
  const wrong = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
  ]);
  const { publicKey } = await keyPair.make();
  await expect(keyAgreement(wrong, publicKey)).rejects.toMatchObject({
    name: 'InvalidAccessError',
  });
});
