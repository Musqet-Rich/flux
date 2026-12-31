import { holdFolder } from '../hold-folder.ts';
import { moveMark } from './move-mark.ts';
import { moveWords } from './move-words.ts';
import { moving } from './moving.ts';

// For who holds the folder already.
const held = (folder: string, warn: (sentence: string) => void): void => {
  const move = moving.finish(folder);
  if (move !== undefined) warn(moveWords.finished(folder, move));
};

// Ends a move that a fluxd or a command was cut off in, and says what that was. Before anything is
// looked for in the folder, as a part of the box may still be beside it.
const first = (folder: string, warn: (sentence: string) => void): void => {
  if (!moveMark.isThere(folder)) return;
  const release = holdFolder(folder);
  try {
    held(folder, warn);
  } finally {
    release();
  }
};

export const finishMove: { held: typeof held; first: typeof first } = { held, first };
