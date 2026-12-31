import { holdFolder } from '../hold-folder.ts';
import { installedMark } from '../installed-mark.ts';
import { startTrouble } from '../start-trouble.ts';
import { wentBack } from '../update/went-back.ts';
import { finishMove } from './finish-move.ts';
import { matchFormat, type OwnFormat } from './match-format.ts';

// Keeps every other fluxd out of the folder until the function it gives is called, and sees to it that
// what is in there is for this one to read.
export const takeFolder = (
  folder: string,
  warn: (sentence: string) => void,
  // Only a test gives it.
  format?: OwnFormat,
): (() => void) => {
  const release = holdFolder(folder);
  try {
    // Whoever was moving something may have been cut off since the folder was looked at.
    finishMove.held(folder, warn);
    matchFormat(folder, warn, format ?? { isBack: wentBack() !== undefined });
    installedMark.write(folder);
    return release;
  } catch (error) {
    release();
    throw startTrouble(error, folder);
  }
};
