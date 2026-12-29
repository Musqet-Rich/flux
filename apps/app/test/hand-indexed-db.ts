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

  #transaction(values: Map<string, unknown>): object {
    const events = new EventTarget();
    const copy = new Map(values);
    let isAborted = false;
    const reading: Asked = new EventTarget();
    const store = {
      get: () => reading,
      put: (value: unknown, key: string) => {
        if (this.trouble === 'takes no key') throw new Error('DataCloneError: secret things');
        copy.set(key, structuredClone(value));
      },
    };
    const run = async (before: Promise<void>): Promise<void> => {
      await before;
      const now: unknown = structuredClone(values.get('home'));
      give(reading, this.trouble === 'loses keys' ? webkitFault(now) : now);
      await Promise.resolve();
      if (isAborted || this.trouble === 'full') {
        events.dispatchEvent(new Event('abort'));
        return;
      }
      for (const [key, value] of copy) values.set(key, value);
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
