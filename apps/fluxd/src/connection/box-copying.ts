import { copier } from '../log/copier.ts';
import type { LogStore } from '../log/log-store.ts';
import { ownEntries } from '../log/own-entries.ts';
import { tryAgain } from '../log/try-again.ts';
import { watchDamage } from '../log/watch-damage.ts';
import { askedToCopy } from './asked-to-copy.ts';
import { hearBox } from './hear-box.ts';
import { inNetwork, type InNetworkOptions } from './in-network.ts';
import { ReachedBoxes } from './reached-boxes.ts';
import { watchOthers, type WatchOthersOptions } from './watch-others.ts';

export interface BoxCopyingOptions extends InNetworkOptions {
  readonly store: LogStore;
  readonly members: InNetworkOptions['members'] & WatchOthersOptions['members'];
  readonly now: () => number;
  // Says a sentence to the operator.
  readonly warn: (sentence: string) => void;
}

export interface BoxCopying {
  // Hears what comes on the lines of other full boxes, beside whoever answers them.
  readonly beside: ReturnType<typeof hearBox>;
  // What another full box can ask of it, on a line of its own.
  readonly asks: ReturnType<typeof askedToCopy>;
  readonly close: () => void;
}

// The same store. `hasRoom` is called whenever something that came was stored.
const noticing = (store: LogStore, hasRoom: () => void): LogStore => ({
  ...store,
  take: (...came) => {
    const taken = store.take(...came);
    if (taken.includes('taken')) hasRoom();
    return taken;
  },
});

// Copies the log between this box and the other full ones, over the lines that there are (1-log, 3.2).
// What the disk has damaged is asked of them too, and given up at once if there is nobody to have it.
export const boxCopying = (options: BoxCopyingOptions): BoxCopying => {
  const { store, members, others, now, warn } = options;
  const boxes: ReachedBoxes = new ReachedBoxes({
    met: (box) => {
      again.start();
      copying.met(box);
    },
    left: (box) => {
      again.safely(() => {
        copying.left(box);
      });
      if (boxes.size === 0) again.stop();
    },
  });
  const copying = copier(
    noticing(store, () => {
      again.hasRoom();
    }),
    inNetwork(options),
    boxes,
    (step) => {
      again.safely(step);
    },
  );
  const { resume, wrote } = copying;
  const again = tryAgain({ resume, now, warn });
  const beside = hearBox({ store, boxes, copying, again });
  const isHeard = (): boolean => boxes.size > 0;
  const ends = [
    watchDamage({ store, resume, warn }),
    ownEntries({ store, isHeard, told: wrote }),
    watchOthers({ store, others, members, again, resume }),
  ];

  return {
    beside,
    asks: askedToCopy(copying),
    close: () => {
      for (const end of ends) end();
      again.stop();
    },
  };
};
