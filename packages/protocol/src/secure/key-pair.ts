import { base64url } from './base64url.ts';
import { keyAgreement } from './key-agreement.ts';
import { SecureError } from './secure-error.ts';

// An X25519 pair (3-security, 2.2), permanent or for one connection.
export interface KeyPair {
  // 32 bytes as base64url, as `ids.isKey` wants it.
  publicKey: string;
  // Used through WebCrypto only. Everything here works with one that cannot be copied out.
  privateKey: CryptoKey;
}

// The public key of the private key 1 (RFC 7748, section 6.1). With it, a private key gives its own
// public key.
const basePoint = new Uint8Array(32);
basePoint[0] = 9;

// The private key cannot be copied out, unless `copyable`. A box needs that, once, to write its key to
// disk, and an app whose browser would lose the key, to have it encrypted there.
const make = async ({ copyable = false }: { copyable?: boolean } = {}): Promise<KeyPair> => {
  const pair = await crypto.subtle.generateKey('X25519', copyable, ['deriveBits']);
  // Always a pair for X25519, but the types that Node comes with do not say so.
  if (!('publicKey' in pair)) throw new SecureError('bad_key');
  const publicKey = await crypto.subtle.exportKey('raw', pair.publicKey);
  return { publicKey: base64url.encode(new Uint8Array(publicKey)), privateKey: pair.privateKey };
};

// A copyable private key as bytes to store (PKCS #8). They are the secret itself.
const save = async ({ privateKey }: KeyPair): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await crypto.subtle.exportKey('pkcs8', privateKey));

const importPrivate = async (saved: Uint8Array<ArrayBuffer>): Promise<CryptoKey> => {
  try {
    return await crypto.subtle.importKey('pkcs8', saved, 'X25519', false, ['deriveBits']);
  } catch {
    throw new SecureError('bad_key');
  }
};

// The pair back from what `save` gave, now not copyable. The public key is worked out from the
// private one, so the two cannot disagree.
const load = async (saved: Uint8Array<ArrayBuffer>): Promise<KeyPair> => {
  const privateKey = await importPrivate(saved);
  const publicKey = await keyAgreement(privateKey, base64url.encode(basePoint));
  return { publicKey: base64url.encode(publicKey), privateKey };
};

export const keyPair: { make: typeof make; save: typeof save; load: typeof load } = {
  make,
  save,
  load,
};
