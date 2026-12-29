import { TooMuchError } from './too-much-error.ts';

export interface ReadLimits {
  // Called at each step of the reading.
  checkTime: () => void;
  // Called for all that is going to be drawn.
  draw: (depth: number, things?: number) => void;
}

const deepest = 40;
const most = 40_000;

// In milliseconds, and far more than an honest message takes, also the first one on a slow phone. One
// that is being written is read again with each piece, and a miss lasts only until the next.
const timeFor = { whole: 500, writing: 150 } as const;

// What the reading of one message may cost. A text can be made so that reading it takes minutes, or
// so that a short one makes millions of cells. Throws when it is too much.
export const readLimits = (
  state: keyof typeof timeFor,
  now = (): number => performance.now(),
): ReadLimits => {
  const end = now() + timeFor[state];
  let drawn = 0;
  return {
    checkTime: () => {
      if (now() > end) throw new TooMuchError('Takes too long to read');
    },
    draw: (depth, things = 1) => {
      drawn += things;
      if (depth > deepest || drawn > most) throw new TooMuchError('Too much to draw');
    },
  };
};
