import type { Trial } from './shelf.ts';
import type { StoredPair } from './stored-pair.ts';
import { storedPair } from './stored-pair.ts';

// Whether this browser gives back a pair that is kept like this, and it can still be used. It is
// tried and never told from the browser's name, and not where the key is kept: a browser that loses a
// key loses all that is kept in one value with it.
export const isGivenBack = async (trial: Trial, pair: StoredPair): Promise<boolean> =>
  (await storedPair.open(await trial(pair))) !== undefined;
