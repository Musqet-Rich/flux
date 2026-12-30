import { readFileSync } from 'node:fs';

import { errorCode } from '../error-code.ts';

export interface FailedReads {
  // All of a file, or nothing if the disk does not give it.
  readonly whole: (path: string) => Buffer | undefined;
  // Whether the disk did not give it, the last time that it was read.
  readonly isUnread: (path: string) => boolean;
}

// Such a disk can take seconds to say no, and fluxd does nothing else meanwhile.
const tryAgain = 60_000;

// A disk may open a file and then fail while it is read, which nobody can tell before. So it is
// remembered of a file, and that is read once more after a while.
export const failedReads = (now: () => number): FailedReads => {
  const failed = new Map<string, number>();
  const whole = (path: string): Buffer | undefined => {
    try {
      const bytes = readFileSync(path);
      failed.delete(path);
      return bytes;
    } catch (error) {
      // One that was deleted can come again, whole.
      if (errorCode(error) === 'ENOENT') failed.delete(path);
      else failed.set(path, now());
      return undefined;
    }
  };
  return {
    whole,
    isUnread: (path) => {
      const at = failed.get(path);
      if (at === undefined) return false;
      // The clock may have been set back since.
      return Math.abs(now() - at) < tryAgain || whole(path) === undefined;
    },
  };
};
