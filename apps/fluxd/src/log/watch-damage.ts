import type { LogStore } from './log-store.ts';

export interface DamageWatch {
  store: Pick<LogStore, 'damaged' | 'watch'>;
  // `resume` of the copier, which asks the other boxes for a good copy.
  resume: () => void;
  // Says a sentence to the operator.
  warn: (sentence: string) => void;
}

// Calls `resume` whenever a read has found something more that the disk has damaged, whoever read
// it, and at the start if there is something. Gives what ends it.
export const watchDamage = ({ store, resume, warn }: DamageWatch): (() => void) => {
  let known = '';
  let isOver = false;
  const ask = (): void => {
    if (isOver) return;
    try {
      const places = JSON.stringify(store.damaged());
      const isMore = places !== known && places !== '[]';
      known = places;
      if (isMore) resume();
    } catch {
      // The next change tries it again.
      known = '';
      warn('what the disk has damaged could not be asked for from the other boxes.');
    }
  };
  // Later, as it may be the copier itself that reads, and is in the middle of something.
  const look = (): void => {
    queueMicrotask(ask);
  };
  look();
  const unwatch = store.watch(look);
  return () => {
    isOver = true;
    unwatch();
  };
};
