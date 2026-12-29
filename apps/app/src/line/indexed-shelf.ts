import { KeepError } from './keep-error.ts';
import type { Shelf } from './shelf.ts';

// IndexedDB is the only storage of a browser that takes a key that cannot be copied out
// (3-security, 2.2).

const store = 'kept';
const slot = 'home';

const opened = (factory: IDBFactory, name: string): Promise<IDBDatabase> => {
  const { promise, resolve, reject } = Promise.withResolvers<IDBDatabase>();
  const asked = factory.open(name, 1);
  asked.addEventListener('upgradeneeded', () => {
    asked.result.createObjectStore(store);
  });
  asked.addEventListener('success', () => {
    resolve(asked.result);
  });
  asked.addEventListener('error', () => {
    reject(new KeepError('no_storage'));
  });
  return promise;
};

// What is there, and then what `next` makes of it, in one transaction. Another tab waits for it.
const changed = (database: IDBDatabase, next?: (now: unknown) => unknown): Promise<unknown> => {
  const { promise, resolve, reject } = Promise.withResolvers<unknown>();
  const transaction = database.transaction(store, next === undefined ? 'readonly' : 'readwrite', {
    // A key that was said to be kept has to outlive a phone that switches off.
    durability: 'strict',
  });
  let value: unknown;
  const asked = transaction.objectStore(store).get(slot);
  asked.addEventListener('success', () => {
    value = asked.result;
    if (next === undefined) return;
    try {
      value = next(asked.result);
      // What a browser cannot read now, a later version of it may, so nothing is put in its place.
      if (value !== asked.result) transaction.objectStore(store).put(value, slot);
    } catch {
      // Such as a browser that has the storage and does not take a key in it.
      transaction.abort();
    }
  });
  transaction.addEventListener('complete', () => {
    resolve(value);
  });
  // An error ends in it too.
  transaction.addEventListener('abort', () => {
    reject(new KeepError('no_storage'));
  });
  return promise;
};

// Opened for each use and closed after it, so that no tab holds up another.
const using = async (
  factory: IDBFactory | undefined,
  name: string,
  next?: (now: unknown) => unknown,
): Promise<unknown> => {
  if (factory === undefined) throw new KeepError('no_storage');
  let database: IDBDatabase | undefined;
  try {
    database = await opened(factory, name);
    return await changed(database, next);
  } catch {
    // Some browsers throw where others give an error, and theirs may say anything.
    throw new KeepError('no_storage');
  } finally {
    database?.close();
  }
};

export const indexedShelf = (factory: IDBFactory | undefined, name = 'flux'): Shelf => ({
  read: () => using(factory, name),
  change: (next) => using(factory, name, next),
});
