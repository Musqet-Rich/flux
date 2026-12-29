import { inIndexedDb } from './in-indexed-db.ts';
import type { Trial } from './shelf.ts';

const name = 'flux.trial';

// A try takes a moment. One this old belongs to a page that was closed in the middle of it.
const mostTime = 60_000;
// The name of a place begins with its time.
const isLeft = (place: IDBValidKey): boolean =>
  typeof place !== 'string' || !(Math.abs(Date.now() - Number(place.split(' ')[0])) < mostTime);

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
          for (const one of places.filter((each) => isLeft(each))) kept.delete(one);
          kept.put(value, place);
        },
      });
      return await inIndexedDb(factory, name, {
        mode: 'readonly',
        ask: (kept): IDBRequest<unknown> => kept.get(place),
        make: (found) => found,
      });
    } finally {
      // If the browser does not do it now, the next try does.
      await inIndexedDb(factory, name, {
        mode: 'readwrite',
        ask: (kept) => kept.delete(place),
        make: () => {},
      }).catch(() => {});
    }
  };
