import type { KeyPair } from '@flux/protocol';
import { keyPair } from '@flux/protocol';

import { isGivenBack } from './is-given-back.ts';
import { KeepError } from './keep-error.ts';
import type { Trial } from './shelf.ts';

const made = async (): Promise<KeyPair> => {
  try {
    return await keyPair.make();
  } catch {
    throw new KeepError('no_key');
  }
};

// A new key that cannot be copied out of this browser, and that it was seen to give back. Before
// anybody is asked to let it in. Fails with a `KeepError` where the browser cannot do that: there is
// no other way to keep the key, and so no pairing (3-security, 2.3).
export const makeKey = async (trial: Trial): Promise<KeyPair> => {
  const pair = await made();
  if (await isGivenBack(trial, pair)) return pair;
  throw new KeepError('loses_key');
};
