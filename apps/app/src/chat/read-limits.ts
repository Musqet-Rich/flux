import { TooMuchError } from './too-much-error.ts';

export interface ReadLimits {
  // Called for the letters that were looked through and led to nothing.
  look: (letters: number) => void;
  // Called for all that is going to be drawn.
  draw: (depth: number, things?: number) => void;
  // Whether there is room for one more formula. Once there is none, all that follow are text, and the
  // rest of the message is still formatted.
  maths: (cost: number) => boolean;
  // Whether the message may end in the middle of something.
  isWriting: boolean;
}

const deepest = 40;
const most = 40_000;
// In the unit of `mathsCost`: some 6,600 letters of maths. Drawing them takes about 45 ms on a computer.
const mostMaths = 20_000;

// In letters, and far more than an honest message takes. One that is being written is read again
// with each piece.
const lettersFor = { whole: 2_000_000, writing: 1_000_000 } as const;

// What the reading of one message may cost. A text can be made so that reading it takes minutes, or
// so that a short one makes millions of cells. Throws when it is too much. It counts what is done and
// never the time, so that a message looks the same on every device, however busy that is.
export const readLimits = (state: keyof typeof lettersFor): ReadLimits => {
  let looked = 0;
  let drawn = 0;
  let maths = 0;
  return {
    look: (letters) => {
      looked += letters;
      if (looked > lettersFor[state]) throw new TooMuchError('Too much to look through');
    },
    draw: (depth, things = 1) => {
      drawn += things;
      if (depth > deepest || drawn > most) throw new TooMuchError('Too much to draw');
    },
    maths: (cost) => {
      maths += cost;
      return maths <= mostMaths;
    },
    isWriting: state === 'writing',
  };
};
