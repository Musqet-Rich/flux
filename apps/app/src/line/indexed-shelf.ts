import { inIndexedDb } from './in-indexed-db.ts';
import type { Shelf } from './shelf.ts';

// IndexedDB is the only storage of a browser that takes a key that cannot be copied out
// (3-security, 2.2).

const slot = 'home';
const ask = (kept: IDBObjectStore): IDBRequest<unknown> => kept.get(slot);

export const indexedShelf = (factory: IDBFactory | undefined): Shelf => ({
  read: () => inIndexedDb(factory, 'flux', { mode: 'readonly', ask, make: (found) => found }),
  change: (next) =>
    inIndexedDb(factory, 'flux', {
      mode: 'readwrite',
      ask,
      make: (found, kept) => {
        const value = next(found);
        // What a browser cannot read now, a later version of it may, so nothing is put in its place.
        if (value !== found) kept.put(value, slot);
        return value;
      },
    }),
});
