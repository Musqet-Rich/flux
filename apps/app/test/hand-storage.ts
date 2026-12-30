// The private storage of a browser and its locks, for a page that has neither. Not a test itself.
import { vi } from 'vitest';

interface Lock {
  isOver: Promise<unknown>;
}
// What the browser is asked for, one after the other.
export type Step = 'room' | 'lock' | 'folder' | 'file' | 'writer' | 'write' | 'close';
type Granted = (lock: object | null) => Promise<unknown>;

const missing = (): DOMException => new DOMException('there is none', 'NotFoundError');
const inUse = (): DOMException => new DOMException('in use', 'NoModificationAllowedError');

export class HandStorage {
  readonly files = new Map<string, Blob>();
  quota = 1000;
  usage = 0;
  // An older Safari has the folder, and nothing that writes into it.
  canWrite = true;
  // What it does not answer, until `answer` is called.
  silent: Step | undefined;
  // How many parts were written.
  writes = 0;
  readonly #answered = Promise.withResolvers<true>();
  // The files that something still writes into: a browser does not remove those.
  readonly #open = new Set<string>();
  readonly #locks = new Map<string, Lock>();

  // The names that a page has a lock on.
  get locked(): readonly string[] {
    return [...this.#locks.keys()];
  }

  // It answers after all, also what it was asked before.
  answer(): void {
    this.silent = undefined;
    this.#answered.resolve(true);
  }

  // The page has them from now on, until the test is over.
  put(): void {
    const folder = {
      keys: () => new Set(this.files.keys()).values(),
      getFileHandle: async (name: string) => {
        await this.#reach('file');
        this.files.set(name, new Blob());
        return this.#handle(name);
      },
      removeEntry: (name: string) => {
        if (this.#open.has(name)) return Promise.reject(inUse());
        return this.files.delete(name) ? Promise.resolve() : Promise.reject(missing());
      },
    };
    const top = { getDirectoryHandle: () => Promise.resolve(folder) };
    vi.stubGlobal('navigator', {
      storage: {
        getDirectory: async () => {
          await this.#reach('folder');
          return top;
        },
        estimate: async () => {
          await this.#reach('room');
          return { quota: this.quota, usage: this.usage };
        },
      },
      locks: {
        request: (name: string, ...rest: [Granted] | [object, Granted]) =>
          this.#request(name, rest.at(-1) as Granted),
      },
    });
  }

  async #reach(step: Step): Promise<void> {
    if (this.silent === step) await this.#answered.promise;
  }

  // Only for a name that is free, or with `ifAvailable`.
  async #request(name: string, granted: Granted): Promise<unknown> {
    await this.#reach('lock');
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
    return {
      createWritable: this.canWrite
        ? async () => {
            await this.#reach('writer');
            return this.#writer(name);
          }
        : undefined,
      getFile: () => Promise.resolve(this.files.get(name)),
    };
  }

  // As a browser has it: `abort` waits for the step that is on its way, and after it nothing is taken.
  #writer(name: string): object {
    let written = new Blob();
    let step: Promise<void> = Promise.resolve();
    this.#open.add(name);
    const next = (does: () => Promise<void>): Promise<void> => {
      if (!this.#open.has(name)) return Promise.reject(new TypeError('it is closed'));
      step = does();
      return step;
    };
    return {
      write: (part: Uint8Array<ArrayBuffer>) =>
        next(async () => {
          this.writes += 1;
          await this.#reach('write');
          written = new Blob([written, part]);
        }),
      close: () =>
        next(async () => {
          await this.#reach('close');
          this.files.set(name, written);
          this.#open.delete(name);
        }),
      abort: async () => {
        await step;
        this.#open.delete(name);
      },
    };
  }
}
