import type { LogStore } from './log-store.ts';

export interface OwnEntry {
  readonly log: string;
  readonly seq: number;
  readonly text: string;
}

export interface OwnEntriesOptions {
  readonly store: Pick<LogStore, 'log' | 'last' | 'after' | 'watch'>;
  // Whether anybody is to be told. What is written while nobody is gets told to nobody.
  readonly isHeard: () => boolean;
  // Must not throw.
  readonly told: (entries: readonly OwnEntry[]) => void;
}

// Tells of each entry that this box writes, in order, once it is stored. Gives what ends it.
export const ownEntries = ({ store, isHeard, told }: OwnEntriesOptions): (() => void) => {
  const { log } = store;
  let last = store.last(log);
  const look = (): void => {
    const upTo = store.last(log);
    while (isHeard() && last < upTo) {
      const from = last;
      const texts = store.after(log, from);
      // What follows is damaged. Whoever misses it asks.
      if (texts.length === 0) break;
      // If that found something damaged, this was called for it meanwhile, and has told of them.
      if (last !== from) continue;
      last += texts.length;
      told(texts.map((text, at) => ({ log, seq: from + 1 + at, text })));
    }
    last = Math.max(last, upTo);
  };
  return store.watch(({ logs }) => {
    if (logs.has(log)) look();
  });
};
