import { inIndexedDb } from './in-indexed-db.ts';
import type { Trial } from './shelf.ts';
import { trialPlaces } from './trial-places.ts';

const { name, clearLeft } = trialPlaces;

// Each try has a place of its own, or two tabs that pair at one moment would find what the other put
// there, or nothing.
export const indexedTrial =
  (factory: IDBFactory | undefined): Trial =>
  async (value) => {
    const place = `${Date.now()} ${crypto.randomUUID()}`;
    try {
      await inIndexedDb(factory, name, {
        mode: 'readwrite',
        ask: (kept) => kept.getAllKeys(),
        make: (places, kept) => {
          clearLeft(places, kept);
          kept.put(value, place);
        },
      });
      return await inIndexedDb(factory, name, {
        mode: 'readonly',
        ask: (kept): IDBRequest<unknown> => kept.get(place),
        make: (found) => found,
      });
    } finally {
      // If the browser does not do it now, a later start does.
      await inIndexedDb(factory, name, {
        mode: 'readwrite',
        ask: (kept) => kept.delete(place),
        make: () => {},
      }).catch(() => {});
    }
  };
