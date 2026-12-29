import { KeepError } from './keep-error.ts';

const store = 'kept';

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

interface Use<T> {
  mode: IDBTransactionMode;
  ask: (kept: IDBObjectStore) => IDBRequest<T>;
  make: (found: T, kept: IDBObjectStore) => unknown;
}

// What is asked for, and then what `make` makes of it, in one transaction. Another tab waits for it.
const inOne = <T>(database: IDBDatabase, { mode, ask, make }: Use<T>): Promise<unknown> => {
  const { promise, resolve, reject } = Promise.withResolvers<unknown>();
  const transaction = database.transaction(store, mode, {
    // A key that was said to be kept has to outlive a phone that switches off.
    durability: 'strict',
  });
  const kept = transaction.objectStore(store);
  let value: unknown;
  const asked = ask(kept);
  asked.addEventListener('success', () => {
    try {
      value = make(asked.result, kept);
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

// One use of the browser's storage. It is opened for each and closed after it, so that no tab holds up
// another. Fails with a `KeepError` only.
export const inIndexedDb = async <T>(
  factory: IDBFactory | undefined,
  name: string,
  use: Use<T>,
): Promise<unknown> => {
  if (factory === undefined) throw new KeepError('no_storage');
  let database: IDBDatabase | undefined;
  try {
    database = await opened(factory, name);
    return await inOne(database, use);
  } catch {
    // Some browsers throw where others give an error, and theirs may say anything.
    throw new KeepError('no_storage');
  } finally {
    database?.close();
  }
};
