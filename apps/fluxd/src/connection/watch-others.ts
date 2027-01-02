import type { LogStore } from '../log/log-store.ts';
import type { TryAgain } from '../log/try-again.ts';
import type { Members } from '../members/members.ts';
import type { BoxesAwake } from './boxes-awake.ts';

export interface WatchOthersOptions {
  readonly store: Pick<LogStore, 'damaged'>;
  readonly others: Pick<BoxesAwake, 'watch'>;
  readonly members: Pick<Members, 'watch'>;
  readonly again: Pick<TryAgain, 'safely'>;
  // `resume` of the copier.
  readonly resume: () => void;
}

// Whoever turns out not to copy, or is removed, is not waited for any more with what the disk has damaged.
// Gives what ends it.
export const watchOthers = ({
  store,
  others,
  members,
  again,
  resume,
}: WatchOthersOptions): (() => void) => {
  let isOver = false;
  const look = (): void => {
    again.safely(() => {
      if (store.damaged().length > 0) resume();
    });
  };
  const unwatch = others.watch(look);
  members.watch(() => {
    if (!isOver) look();
  });
  return () => {
    isOver = true;
    unwatch();
  };
};
