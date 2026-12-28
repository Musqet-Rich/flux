import { DiskFullError } from '../src/log/disk-full-error.ts';
import type { Box } from './start-box.ts';

// Refuses to store what this picks, for as long as the disk is said to be full.
export const fullDisk = (
  isFor: (kinds: readonly string[]) => boolean,
): { full: boolean; around: (store: Box['store']) => Box['store'] } => {
  const disk = {
    full: true,
    around: (store: Box['store']): Box['store'] => ({
      ...store,
      append: (drafts) => {
        if (disk.full && isFor(drafts.map(({ kind }) => kind))) {
          throw new DiskFullError(new Error('made up'));
        }
        return store.append(drafts);
      },
    }),
  };
  return disk;
};
