import type { BoxInfo } from '@flux/protocol';

import type { Draft } from './log/log-store.ts';
import { roomIn } from './room-in.ts';
import { openLimit } from './team/open-limit.ts';

// What the operator should know of this box as a whole, each since when. It stands in its `box.info`, so a
// restart does not forget it, and nobody is told of it twice.
type Worries = Pick<BoxInfo, 'diskLow' | 'opensRefused'>;

export interface BoxWorriesOptions {
  // The data folder.
  readonly folder: string;
  // What the last `box.info` of this box said.
  readonly last: Worries | undefined;
  readonly now: () => number;
  // One of them began or is over. Never called before `now` or `look` was.
  readonly changed: () => void;
  // Whether the last `box.info` could not be written. Then `changed` is called at each look.
  readonly isUnwritten: () => boolean;
  // Says a sentence to the operator, at the terminal.
  readonly warn: (sentence: string) => void;
}

export interface BoxWorries {
  // Only those that there are.
  readonly now: () => Worries;
  // Hears of what is written.
  readonly saw: (drafts: readonly Draft[]) => void;
  // Looks at the disk and the clock, as it does every minute by itself.
  readonly look: () => void;
  readonly close: () => void;
}

const megabyte = 1_048_576;
// Well above the 256 MB at which files and details are refused (`must-have-room.ts`).
const little = 1024 * megabyte;
// Not before there is this much is it over, or a disk just at the line would be told of again and again.
const enough = 2048 * megabyte;
const minute = 60_000;

const leftIn = (folder: string): number | undefined => {
  try {
    return roomIn(folder);
  } catch {
    // The disk does not say. Then all stays as it was.
    return undefined;
  }
};

const lowDisk = (folder: string): string =>
  `the disk with ${folder} has less than 1 GB left. Make room there: on a full disk nothing can be written.`;

const isRefusal = ({ kind, body }: Draft): boolean =>
  kind === 'command.result' && 'code' in body && body.code === 'opened_enough';

export const boxWorries = (options: BoxWorriesOptions): BoxWorries => {
  const { folder, last, now, changed, isUnwritten, warn } = options;
  let diskLow = last?.diskLow ?? undefined;
  let opensRefused = last?.opensRefused ?? undefined;
  // Every start says it, as whoever starts fluxd may never look at the app.
  let isSaid = false;
  const step = (does: () => void): void => {
    const before = [diskLow, opensRefused];
    does();
    if (before[0] !== diskLow || before[1] !== opensRefused || isUnwritten()) changed();
  };
  const look = (): void => {
    step(() => {
      const left = leftIn(folder);
      if (left !== undefined && left < little) diskLow ??= now();
      if (left !== undefined && left >= enough) diskLow = undefined;
      if (diskLow !== undefined && !isSaid) warn(lowDisk(folder));
      isSaid = diskLow !== undefined;
      // Longer than any one refusal holds, so sessions that go on trying are told of once a day at most.
      // One of a time yet to come was written by a clock that was ahead, and would stay for as long as it was.
      const at = now();
      if (opensRefused !== undefined && (opensRefused > at || at - opensRefused >= openLimit.day)) {
        opensRefused = undefined;
      }
    });
  };
  const clock = setInterval(look, minute);
  return {
    now: () => ({
      ...(diskLow !== undefined && { diskLow }),
      ...(opensRefused !== undefined && { opensRefused }),
    }),
    saw: (drafts) => {
      if (!drafts.some((one) => isRefusal(one))) return;
      step(() => {
        opensRefused ??= now();
      });
    },
    look,
    close: () => {
      clearInterval(clock);
    },
  };
};
