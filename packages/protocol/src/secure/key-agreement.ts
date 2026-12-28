import { ids } from '../ids.ts';
import { base64url } from './base64url.ts';
import { SecureError } from './secure-error.ts';

// WebCrypto must refuse an all-zero secret, and reports it with this name.
const isRefusal = (error: unknown): boolean =>
  error instanceof DOMException && error.name === 'OperationError';

const derive = async (privateKey: CryptoKey, publicKey: CryptoKey): Promise<ArrayBuffer> => {
  try {
    return await crypto.subtle.deriveBits({ name: 'X25519', public: publicKey }, privateKey, 256);
  } catch (error) {
    throw isRefusal(error) ? new SecureError('weak_key') : error;
  }
};

// X25519 (RFC 7748): the 32 bytes that only the holders of the two private keys can work out. They
// are key material, never a key for a message by themselves.
//
// A few public keys, of "low order", give everybody the same all-zero secret. Whoever sends one
// needs no private key, so it is refused.
export const keyAgreement = async (
  privateKey: CryptoKey,
  publicKey: string,
): Promise<Uint8Array<ArrayBuffer>> => {
  if (!ids.isKey(publicKey)) throw new SecureError('bad_key');
  const other = await crypto.subtle.importKey(
    'raw',
    base64url.decode(publicKey),
    'X25519',
    true,
    [],
  );
  const secret = new Uint8Array(await derive(privateKey, other));
  // Looked at again here, since not every browser has always refused it. All bytes are read, so the
  // time taken says nothing about them.
  if (secret.reduce((all, byte) => all | byte, 0) === 0) throw new SecureError('weak_key');
  return secret;
};
