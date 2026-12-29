import type { KeyPair } from '@flux/protocol';
import { keyPair } from '@flux/protocol';

import { isGivenBack } from './is-given-back.ts';
import { KeepError } from './keep-error.ts';
import type { Shelf } from './shelf.ts';
import type { StoredPair } from './stored-pair.ts';
import { wrappedKey } from './wrapped-key.ts';

export interface MadeKey {
  pair: KeyPair;
  // As this browser can keep it.
  stored: StoredPair;
}

const plain = async (): Promise<KeyPair> => {
  try {
    return await keyPair.make();
  } catch {
    throw new KeepError('no_key');
  }
};

const wrapped = async (): Promise<MadeKey> => {
  try {
    const made = await wrappedKey.make();
    return { pair: made.pair, stored: { publicKey: made.pair.publicKey, wrapped: made.wrapped } };
  } catch {
    throw new KeepError('loses_key');
  }
};

// A new key that cannot be copied out of this browser, in the way that this browser was seen to give
// back. Before anybody is asked to let it in. Fails with a `KeepError` if there is no such way.
export const makeKey = async (trial: Shelf): Promise<MadeKey> => {
  const pair = await plain();
  if (await isGivenBack(trial, pair)) return { pair, stored: pair };
  const made = await wrapped();
  if (await isGivenBack(trial, made.stored)) return made;
  throw new KeepError('loses_key');
};
