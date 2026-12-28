import { ids } from '../ids.ts';
import { base64url } from './base64url.ts';
import { SecureError } from './secure-error.ts';

// A public key of low order is refused with one of these names: `OperationError` where the secret is
// made, as WebCrypto asks, or already `DataError` where the key is read, as Firefox does it.
const isRefusal = (error: unknown): boolean =>
  error instanceof DOMException && (error.name === 'OperationError' || error.name === 'DataError');

const derive = async (
  privateKey: CryptoKey,
  other: Uint8Array<ArrayBuffer>,
): Promise<ArrayBuffer> => {
  try {
    const publicKey = await crypto.subtle.importKey('raw', other, 'X25519', true, []);
    return await crypto.subtle.deriveBits({ name: 'X25519', public: publicKey }, privateKey, 256);
  } catch (error) {
    throw isRefusal(error) ? new SecureError('weak_key') : error;
  }
};

// X25519 (RFC 7748): the 32 bytes that only the holders of the two private keys can work out. They
// are what HKDF makes keys from, never a key by themselves.
//
// One rule holds in the whole package: the 32 bytes are never the key of an HMAC or the salt of an
// HKDF. The one exception is the proof of a host (`host-proof.ts`), which is frozen that way and has
// no label. A relay may ask for that proof with any key, also one of a member, so anything else made
// the same way could be had from a host by asking.
//
// A few public keys, of "low order", give everybody the same all-zero secret. Whoever sends one
// needs no private key, so it is refused.
export const keyAgreement = async (
  privateKey: CryptoKey,
  publicKey: string,
): Promise<Uint8Array<ArrayBuffer>> => {
  if (!ids.isKey(publicKey)) throw new SecureError('bad_key');
  const secret = new Uint8Array(await derive(privateKey, base64url.decode(publicKey)));
  // Looked at again here, since not every browser has always refused it. All bytes are read, so the
  // time taken says nothing about them.
  if (secret.reduce((all, byte) => all | byte, 0) === 0) throw new SecureError('weak_key');
  return secret;
};
