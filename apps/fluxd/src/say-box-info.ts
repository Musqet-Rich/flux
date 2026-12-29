import { EntryRefusedError } from './log/entry-refused-error.ts';
import type { LogStore } from './log/log-store.ts';

export interface BoxInfoOptions {
  store: LogStore;
  // What its computer is called.
  name?: string | undefined;
  version: string;
  features: readonly string[];
  relays: () => readonly string[];
  // Says a sentence to the operator.
  warn: (sentence: string) => void;
}

export interface BoxInfo {
  // The same store. Whoever writes to this one never gets in before the `box.info`, which has to be
  // the first entry of each log (1-log, 3.4), also if the disk was full when fluxd started.
  store: LogStore;
  close: () => void;
}

// Relays come from a setting, and what is wrong with one must not keep this box from writing.
const writeInfo = (
  { store, warn }: BoxInfoOptions,
  { relays, ...always }: { name?: string; version: string; features: string[]; relays: string[] },
): void => {
  const write = (body: object): void => {
    store.append([{ kind: 'box.info', body }]);
  };
  try {
    write({ ...always, relays });
  } catch (error) {
    if (!(error instanceof EntryRefusedError)) throw error;
    write(always);
    warn('the setting `relays` has an address that cannot be told to others, so none is.');
  }
};

// Writes what this box is: at every start, and again when its relays change.
export const sayBoxInfo = (options: BoxInfoOptions): BoxInfo => {
  const { store, name, version, features, relays, warn } = options;
  let said = '';
  const say = (): void => {
    const body = {
      ...(name !== undefined && { name }),
      version,
      features: [...features],
      relays: [...relays()],
    };
    const text = JSON.stringify(body);
    if (text === said) return;
    writeInfo(options, body);
    said = text;
  };
  // The next entry of this box brings it along if it does not work now.
  const trySay = (): void => {
    try {
      say();
    } catch {
      warn('what this box is could not be written to its log. It is tried again.');
    }
  };
  trySay();
  let isOver = false;
  store.watch(({ kinds }) => {
    if (!kinds.has('setting')) return;
    // Later, as whoever wrote is in the middle of a step.
    queueMicrotask(() => {
      if (!isOver) trySay();
    });
  });
  return {
    store: {
      ...store,
      append: (drafts) => {
        say();
        return store.append(drafts);
      },
    },
    close: () => {
      isOver = true;
    },
  };
};
