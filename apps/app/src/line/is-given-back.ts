import { isRecord } from './is-record.ts';
import type { Shelf } from './shelf.ts';
import type { StoredPair } from './stored-pair.ts';
import { storedPair } from './stored-pair.ts';

// Two tabs may try at one moment, on the same shelf.
const tries = 5;

const idOf = (value: unknown): unknown => (isRecord(value) ? value['id'] : undefined);

// What another tab is trying stays.
const clear = async (trial: Shelf, id: string): Promise<void> => {
  await trial.change((now) => (now === null || idOf(now) === id ? undefined : now));
};

// Whether this browser gives back a pair that is kept like this, and it can still be used. It is
// tried and never told from the browser's name. `trial` is a shelf for this only, and nothing is
// left on it: a browser that loses a key loses all that is kept in one value with it.
export const isGivenBack = async (trial: Shelf, pair: StoredPair): Promise<boolean> => {
  const id = crypto.randomUUID();
  for (let left = tries; left > 0; left -= 1) {
    /* eslint-disable no-await-in-loop -- one after the other is what is tried */
    await trial.change(() => ({ id, pair }));
    const back = await trial.read();
    if (isRecord(back) && back['id'] === id) {
      const isGood = (await storedPair.open(back['pair'])) !== undefined;
      await clear(trial, id);
      return isGood;
    }
    // Lost, and not only covered by another tab. A wrapped one is not lost like this, so then it was
    // the plain one of another tab.
    if (back === null && pair.privateKey !== undefined) break;
    /* eslint-enable no-await-in-loop */
  }
  await clear(trial, id);
  return false;
};
