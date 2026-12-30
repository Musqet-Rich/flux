import { DiskFullError } from '../src/log/disk-full-error.ts';
import type { Box } from './start-box.ts';

export interface RefusingStore {
  readonly around: (store: Box['store']) => Box['store'];
  // From now on it takes all.
  readonly free: () => void;
}

// As if the disk was full whenever something with these words is written, and had room again for the
// next.
export const refusingStore = (words: string): RefusingStore => {
  let isFull = true;
  return {
    around: (store) => ({
      ...store,
      append: (drafts) => {
        if (isFull && JSON.stringify(drafts).includes(words)) {
          throw new DiskFullError(new Error('full'));
        }
        return store.append(drafts);
      },
    }),
    free: () => {
      isFull = false;
    },
  };
};
