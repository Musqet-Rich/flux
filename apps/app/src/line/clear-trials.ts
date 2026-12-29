import { inIndexedDb } from './in-indexed-db.ts';
import { trialPlaces } from './trial-places.ts';

// A page that is closed in the middle of a try leaves a copy of the key behind. It cannot be copied
// out, but once this browser is paired anew or removed nobody expects an old key there.
export const clearTrials = async (factory: IDBFactory | undefined): Promise<void> => {
  try {
    await inIndexedDb(factory, trialPlaces.name, {
      mode: 'readwrite',
      ask: (kept) => kept.getAllKeys(),
      make: trialPlaces.clearLeft,
    });
  } catch {
    // The next start tries it again.
  }
};
