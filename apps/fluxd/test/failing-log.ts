import { DiskFullError } from '../src/log/disk-full-error.ts';
import type { Draft, LogStore } from '../src/log/log-store.ts';

type IsIt = (drafts: readonly Draft[]) => boolean;

// Writes nothing any more from the first of these writes on, or from right after it.
const deadFrom =
  (isIt: IsIt, when: 'before' | 'after') =>
  (store: LogStore): LogStore => {
    let isDead = false;
    const killed = new DiskFullError(new Error('killed'));
    return {
      ...store,
      append: (drafts) => {
        if (isDead) throw killed;
        isDead = isIt(drafts);
        if (isDead && when === 'before') throw killed;
        return store.append(drafts);
      },
    };
  };

// Writes all but these.
const without =
  (isIt: IsIt, error: Error) =>
  (store: LogStore): LogStore => ({
    ...store,
    append: (drafts) => {
      if (isIt(drafts)) throw error;
      return store.append(drafts);
    },
  });

// A log that fails at a chosen write.
export const failingLog = { deadFrom, without };
