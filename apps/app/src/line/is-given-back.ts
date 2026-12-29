import type { KeyPair } from '@flux/protocol';

import { KeepError } from './keep-error.ts';
import type { Trial } from './shelf.ts';
import { storedPair } from './stored-pair.ts';

// In milliseconds. A try takes a moment, also on a slow phone.
const patience = 15_000;

// Some browsers never answer when their storage is stuck. Then nobody knows whether they lose keys.
const inTime = async (back: Promise<unknown>): Promise<unknown> => {
  const late = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    late.reject(new KeepError('no_storage'));
  }, patience);
  try {
    return await Promise.race([back, late.promise]);
  } finally {
    clearTimeout(timer);
  }
};

// Whether this browser gives back a pair that it was given to keep, and it can still be used. It is
// tried and never told from the browser's name, and not where the key is kept: a browser that loses a
// key loses all that is kept in one value with it, and gives `null` for it. If there is no value at
// all, it was cleared away meanwhile. That, and a try that does not end, fails with a `KeepError`.
export const isGivenBack = async (trial: Trial, pair: KeyPair): Promise<boolean> => {
  const back = await inTime(trial(pair));
  if (back === undefined) throw new KeepError('no_storage');
  return (await storedPair.open(back)) !== undefined;
};
