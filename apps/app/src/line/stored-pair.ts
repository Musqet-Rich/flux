import type { KeyPair } from '@flux/protocol';
import { ids } from '@flux/protocol';

import { isRecord } from './is-record.ts';
import type { WrappedKey } from './wrapped-key.ts';
import { wrappedKey } from './wrapped-key.ts';

// A pair as the browser keeps it: with the private key as it is, or wrapped where the browser would
// lose it. With both for a moment, while it goes from the second way to the first (`move-key.ts`).
export interface StoredPair {
  publicKey: string;
  privateKey?: CryptoKey;
  wrapped?: WrappedKey;
}

// A key that can be copied out, or that cannot be used, is none.
const isPrivate = (value: unknown): value is CryptoKey =>
  value instanceof CryptoKey && !value.extractable && value.usages.includes('deriveBits');

const isStored = (value: unknown): value is StoredPair => {
  if (!isRecord(value)) return false;
  const { publicKey, privateKey, wrapped } = value;
  return ids.isKey(publicKey) && (isPrivate(privateKey) || wrappedKey.isWrapped(wrapped));
};

const bytesOf = (key: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(
    atob(key.replaceAll('-', '+').replaceAll('_', '/')),
    (char) => char.codePointAt(0) ?? 0,
  );

const secret = async (privateKey: CryptoKey, other: CryptoKey): Promise<string> =>
  String(
    new Uint8Array(
      await crypto.subtle.deriveBits({ name: 'X25519', public: other }, privateKey, 256),
    ),
  );

// Whether the private key can be used and is the one of this public key. Both ways of agreeing on a
// secret with a pair made for this only then come to the same.
const belongs = async (publicKey: string, privateKey: CryptoKey): Promise<boolean> => {
  const { subtle } = crypto;
  const [other, ours] = await Promise.all([
    subtle.generateKey('X25519', false, ['deriveBits']),
    subtle.importKey('raw', bytesOf(publicKey), 'X25519', true, []),
  ]);
  if (!('publicKey' in other)) return false;
  const [one, two] = await Promise.all([
    secret(privateKey, other.publicKey),
    secret(other.privateKey, ours),
  ]);
  return one === two;
};

const tried = async (
  publicKey: string,
  find: () => CryptoKey | Promise<CryptoKey>,
): Promise<KeyPair | undefined> => {
  try {
    const privateKey = await find();
    return (await belongs(publicKey, privateKey)) ? { publicKey, privateKey } : undefined;
  } catch {
    return undefined;
  }
};

// The pair to use, if either way still gives the right key.
const open = async (value: unknown): Promise<KeyPair | undefined> => {
  if (!isStored(value)) return undefined;
  const { publicKey, privateKey, wrapped } = value;
  const plain = isPrivate(privateKey) ? await tried(publicKey, () => privateKey) : undefined;
  if (plain !== undefined || !wrappedKey.isWrapped(wrapped)) return plain;
  return tried(publicKey, () => wrappedKey.open(wrapped));
};

export const storedPair: { isStored: typeof isStored; open: typeof open } = { isStored, open };
