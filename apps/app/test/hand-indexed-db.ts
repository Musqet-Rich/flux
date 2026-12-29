// As much of IndexedDB as `indexed-shelf.ts` uses. Node has none. It copies what it is given, runs
// one writing transaction at a time and can fail in the ways browsers do. Real browsers are looked
// at by hand. Not a test itself.

import { webkitFault } from './webkit-fault.ts';

type Trouble = 'none' | 'throws' | 'refuses' | 'takes no key' | 'loses keys' | 'full';

type Asked = EventTarget & { result?: unknown };

const give = (asked: Asked, result: unknown): void => {
  asked.result = result;
  asked.dispatchEvent(new Event('success'));
};

export class HandIndexedDb {
  trouble: Trouble = 'none';
  // How many are open now.
  open = 0;
  readonly kept = new Map<string, Map<string, unknown>>();
  #last: Promise<void> = Promise.resolve();

  get factory(): IDBFactory {
    const open = (name: string): Asked => {
      if (this.trouble === 'throws') throw new Error('a private window, and secret things');
      const asked: Asked = new EventTarget();
      queueMicrotask(() => {
        this.#opened(asked, name);
      });
      return asked;
    };
    return { open } as unknown as IDBFactory;
  }

  #opened(asked: Asked, name: string): void {
    if (this.trouble === 'refuses') {
      asked.dispatchEvent(new Event('error'));
      return;
    }
    this.open += 1;
    const isNew = !this.kept.has(name);
    const values = this.kept.get(name) ?? new Map<string, unknown>();
    this.kept.set(name, values);
    const database = {
      createObjectStore: () => {},
      transaction: () => this.#transaction(values),
      close: () => {
        this.open -= 1;
      },
    };
    asked.result = database;
    if (isNew) asked.dispatchEvent(new Event('upgradeneeded'));
    give(asked, database);
  }

  #read(kept: unknown): unknown {
    const value: unknown = structuredClone(kept);
    return this.trouble === 'loses keys' ? webkitFault(value) : value;
  }

  #transaction(values: Map<string, unknown>): object {
    const events = new EventTarget();
    const writes: (() => void)[] = [];
    let isAborted = false;
    const reading: Asked = new EventTarget();
    // What the first request gives, once it is the turn of this transaction.
    let result: (() => unknown) | undefined;
    const ask = (found: () => unknown): Asked => {
      result ??= found;
      return reading;
    };
    const store = {
      get: (key: string) => ask(() => this.#read(values.get(key))),
      getAllKeys: () => ask(() => [...values.keys()]),
      delete: (key: string) => {
        writes.push(() => {
          values.delete(key);
        });
        return ask(() => {});
      },
      put: (value: unknown, key: string) => {
        if (this.trouble === 'takes no key') throw new Error('DataCloneError: secret things');
        const copy = structuredClone(value);
        writes.push(() => {
          values.set(key, copy);
        });
      },
    };
    const run = async (before: Promise<void>): Promise<void> => {
      await before;
      give(reading, result?.());
      await Promise.resolve();
      if (isAborted || this.trouble === 'full') {
        events.dispatchEvent(new Event('abort'));
        return;
      }
      for (const write of writes) write();
      events.dispatchEvent(new Event('complete'));
    };
    this.#last = run(this.#last);
    return Object.assign(events, {
      objectStore: () => store,
      abort: () => {
        isAborted = true;
      },
    });
  }
}
