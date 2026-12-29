import type { KeyPair } from '@flux/protocol';
import { ids } from '@flux/protocol';

import { isRecord } from './is-record.ts';

// A key that can be copied out, or that cannot be used, is none.
const isPrivate = (value: unknown): value is CryptoKey =>
  value instanceof CryptoKey && !value.extractable && value.usages.includes('deriveBits');

// Builds for trials kept `wrapped`, an encrypted key, where the browser lost the normal one. With
// nothing but that it is no pair any more, and the device is paired again.
const isStored = (value: unknown): value is KeyPair =>
  isRecord(value) && ids.isKey(value['publicKey']) && isPrivate(value['privateKey']);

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

// The pair to use, if what came back still is one and works.
const open = async (value: unknown): Promise<KeyPair | undefined> => {
  if (!isStored(value)) return undefined;
  const { publicKey, privateKey } = value;
  try {
    return (await belongs(publicKey, privateKey)) ? { publicKey, privateKey } : undefined;
  } catch {
    return undefined;
  }
};

export const storedPair: { isStored: typeof isStored; open: typeof open } = { isStored, open };
