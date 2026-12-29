import { TooMuchError } from './too-much-error.ts';

export interface ReadLimits {
  // Called at each step of the reading.
  checkTime: () => void;
  // Called for all that is going to be drawn.
  draw: (depth: number, things?: number) => void;
}

const deepest = 40;
const most = 40_000;

// A long message takes a phone a few milliseconds for a thousand letters.
const timeFor = (letters: number): number => Math.min(50 + letters / 200, 400);

// What the reading of one message may cost. A text can be made so that reading it takes minutes, or
// so that a short one makes millions of cells. Throws when it is too much.
export const readLimits = (letters: number, now = (): number => performance.now()): ReadLimits => {
  const end = now() + timeFor(letters);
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
