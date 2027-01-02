import type { Frame } from '@flux/protocol';

import { type CopyingBox, copyingBox } from './copying-box.ts';
import type { HandLine } from './hand-line.ts';

export interface CopyingPair {
  readonly one: CopyingBox;
  readonly two: CopyingBox;
  // A new line between them, both with their hello. It can have another one beside it.
  readonly join: () => JoinedLine;
  // Until nobody has anything to say.
  readonly settle: () => void;
}

export interface JoinedLine {
  readonly ofOne: HandLine;
  readonly ofTwo: HandLine;
  readonly cut: () => void;
}

const passOn = (from: HandLine, to: HandLine): boolean => {
  const frame: Frame | undefined = from.sent.shift();
  if (frame !== undefined) to.says(frame);
  return frame !== undefined;
};

// Two boxes that copy with each other.
export const copyingPair = (): CopyingPair => {
  const [one, two] = [copyingBox('one', ['two']), copyingBox('two', ['one'])];
  const lines = new Set<JoinedLine>();
  return {
    one,
    two,
    join: () => {
      const [ofOne, ofTwo] = [one.line('two'), two.line('one')];
      const joined = {
        ofOne,
        ofTwo,
        cut: () => {
          lines.delete(joined);
          ofOne.ends();
          ofTwo.ends();
        },
      };
      lines.add(joined);
      ofOne.hello();
      ofTwo.hello();
      return joined;
    },
    settle: () => {
      while ([...lines].some(({ ofOne, ofTwo }) => passOn(ofOne, ofTwo) || passOn(ofTwo, ofOne)));
    },
  };
};
