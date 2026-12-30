// The private storage of a browser and its locks, for a page that has neither. Not a test itself.
import { vi } from 'vitest';

interface Lock {
  isOver: Promise<unknown>;
}
type Granted = (lock: object | null) => Promise<unknown>;

const missing = (): DOMException => new DOMException('there is none', 'NotFoundError');

export class HandStorage {
  readonly files = new Map<string, Blob>();
  quota = 1000;
  usage = 0;
  // An older Safari has the folder, and nothing that writes into it.
  canWrite = true;
  readonly #locks = new Map<string, Lock>();

  // The page has them from now on, until the test is over.
  put(): void {
    const folder = {
      keys: () => new Set(this.files.keys()).values(),
      getFileHandle: (name: string) => {
        this.files.set(name, new Blob());
        return Promise.resolve(this.#handle(name));
      },
      removeEntry: (name: string) =>
        this.files.delete(name) ? Promise.resolve() : Promise.reject(missing()),
    };
    const top = { getDirectoryHandle: () => Promise.resolve(folder) };
    vi.stubGlobal('navigator', {
      storage: {
        getDirectory: () => Promise.resolve(top),
        estimate: () => Promise.resolve({ quota: this.quota, usage: this.usage }),
      },
      locks: {
        request: (name: string, ...rest: [Granted] | [object, Granted]) =>
          this.#request(name, rest.at(-1) as Granted),
      },
    });
  }

  // Only for a name that is free, or with `ifAvailable`.
  async #request(name: string, granted: Granted): Promise<unknown> {
    if (this.#locks.has(name)) return granted(null);
    const isOver = granted({ name });
    this.#locks.set(name, { isOver });
    try {
      return await isOver;
    } finally {
      this.#locks.delete(name);
    }
  }

  #handle(name: string): object {
    let written = new Blob();
    const writer = {
      write: (part: Uint8Array<ArrayBuffer>) => {
        written = new Blob([written, part]);
        return Promise.resolve();
      },
      close: () => {
        this.files.set(name, written);
        return Promise.resolve();
      },
      abort: () => Promise.reject(new TypeError('it is closed')),
    };
    return {
      createWritable: () =>
        this.canWrite ? Promise.resolve(writer) : Promise.reject(new TypeError('no such thing')),
      getFile: () => Promise.resolve(this.files.get(name)),
    };
  }
}
