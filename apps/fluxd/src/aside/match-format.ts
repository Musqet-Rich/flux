import { rcFormat } from '@flux/protocol';

import { StartError } from '../start-error.ts';
import { aside } from './aside.ts';
import { asideFolders } from './aside-folders.ts';
import { dataFormat } from './data-format.ts';
import { moveWords } from './move-words.ts';

const refuseLater = (folder: string): never => {
  throw new StartError(
    `the data in ${folder} was written by a later candidate, and this one cannot read it. Update fluxd, or put back what was set aside before with \`fluxd data back\`.`,
  );
};

// Once the operator went back to this fluxd, its last box comes back by itself, and the later one is set aside.
// A number without a box is what the later one leaves if it was ended before it had made its own.
const goBack = (folder: string, own: number, warn: (sentence: string) => void): void => {
  const last = aside.last(folder, own);
  if (last !== undefined) {
    warn(moveWords.cameBack(folder, aside.putBackHeld(folder, last.name, own)));
    return;
  }
  if (dataFormat.read(folder) !== undefined || asideFolders.all(folder).length > 0) {
    refuseLater(folder);
  }
};

export interface OwnFormat {
  // Whether the operator went back to this fluxd.
  readonly isBack: boolean;
  // Its `rcFormat`. Only a test gives another.
  readonly own?: number | undefined;
}

// Before a box is opened, for who holds the folder: this fluxd reads only data of its own `rcFormat`.
// Older data is set aside, and a new box begins. Later data is left alone, unless the operator went back.
export const matchFormat = (
  folder: string,
  warn: (sentence: string) => void,
  { isBack, own = rcFormat }: OwnFormat,
): void => {
  const format = dataFormat.read(folder) ?? (isBack ? dataFormat.left(folder) : undefined);
  if (format !== undefined && format > own) {
    if (isBack) goBack(folder, own, warn);
    else refuseLater(folder);
  }
  if (format !== undefined && format < own) {
    const path = aside.setHeld(folder, own);
    if (path !== undefined) warn(moveWords.outdated(folder, path));
  }
  dataFormat.write(folder, own);
};
