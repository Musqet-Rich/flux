import type { KeyPair } from '@flux/protocol';
import { keyPair } from '@flux/protocol';

import { isRecord } from './is-record.ts';

// The way round a fault of WebKit, and so of every browser on an iPhone: up to Safari 27.2 IndexedDB
// takes an X25519 key and gives back `null` (bugs.webkit.org, 312279 and 328001). For a browser that
// was seen to lose it (`make-key.ts`), the key is kept encrypted, by a key that it does give back and
// that cannot be copied out.
//
// Weaker in one thing (3-security, 2.3): a hostile script inside our own page could copy the private
// key out, where else it could only use it. So it is for such a browser only.
export interface WrappedKey {
  key: CryptoKey;
  iv: Uint8Array<ArrayBuffer>;
  bytes: ArrayBuffer;
}

const cipher = 'AES-GCM';

const isWrapped = (value: unknown): value is WrappedKey => {
  if (!isRecord(value)) return false;
  const { key, iv, bytes } = value;
  return (
    key instanceof CryptoKey &&
    !key.extractable &&
    key.usages.includes('unwrapKey') &&
    iv instanceof Uint8Array &&
    bytes instanceof ArrayBuffer
  );
};

// Gives a key that cannot be copied out. Fails if anything in it was changed.
const open = ({ key, iv, bytes }: WrappedKey): Promise<CryptoKey> =>
  crypto.subtle.unwrapKey('pkcs8', bytes, key, { name: cipher, iv }, 'X25519', false, [
    'deriveBits',
  ]);

// A new pair. The browser encrypts the private key itself, so its bytes never reach our code. For
// that it has to be made as one that can be copied out, and there is a handle to such a one until
// this returns. The handle that is given back is another, which cannot.
const make = async (): Promise<{ pair: KeyPair; wrapped: WrappedKey }> => {
  const [key, { publicKey, privateKey }] = await Promise.all([
    crypto.subtle.generateKey({ name: cipher, length: 256 }, false, ['wrapKey', 'unwrapKey']),
    keyPair.make({ copyable: true }),
  ]);
  // Each key encrypts once, so this is never used twice with one.
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.wrapKey('pkcs8', privateKey, key, { name: cipher, iv });
  const wrapped = { key, iv, bytes };
  return { pair: { publicKey, privateKey: await open(wrapped) }, wrapped };
};

export const wrappedKey: { isWrapped: typeof isWrapped; make: typeof make; open: typeof open } = {
  isWrapped,
  make,
  open,
};
