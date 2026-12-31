import { DiskFullError } from '../src/log/disk-full-error.ts';
import type { Box } from './start-box.ts';

export interface DyingStore {
  // For each fluxd that starts, which lives until it is killed.
  readonly around: (store: Box['store']) => Box['store'];
  // The one that runs now is killed at its write number `at` from here, before it or right after it.
  readonly killAt: (at: number, when: 'before' | 'after') => void;
  readonly spare: () => void;
  readonly isDead: () => boolean;
}

// A log whose fluxd can be killed at any of its writes. From then on that one writes nothing, whatever
// it still tries.
export const dyingStore = (): DyingStore => {
  let left = Infinity;
  let how: 'before' | 'after' = 'before';
  let life = { isDead: false };
  return {
    around: (store) => {
      const mine = { isDead: false };
      life = mine;
      left = Infinity;
      const die = (): never => {
        mine.isDead = true;
        throw new DiskFullError(new Error('killed'));
      };
      return {
        ...store,
        append: (drafts) => {
          if (mine.isDead) die();
          left -= 1;
          if (left > 0) return store.append(drafts);
          if (how === 'after') store.append(drafts);
          return die();
        },
      };
    },
    killAt: (at, when) => {
      left = at;
      how = when;
    },
    spare: () => {
      left = Infinity;
    },
    isDead: () => life.isDead,
  };
};
