import { rcFormat } from '@flux/protocol';

import { StartError } from '../start-error.ts';
import { aside } from './aside.ts';
import { dataFormat } from './data-format.ts';
import { moveWords } from './move-words.ts';

// Before a box is opened, for who holds the folder: this fluxd reads only data of its own `rcFormat`.
// Older data is set aside, and a new box begins. Later data is left alone, as whoever went back to this
// fluxd has older data beside it, or can go on with the later one.
export const matchFormat = (folder: string, warn: (sentence: string) => void): void => {
  const format = dataFormat.read(folder) ?? rcFormat;
  if (format > rcFormat) {
    throw new StartError(
      `the data in ${folder} was written by a later candidate, and this one cannot read it. Update fluxd, or put back what was set aside before with \`fluxd data back\`.`,
    );
  }
  if (format < rcFormat) {
    const path = aside.setHeld(folder);
    if (path !== undefined) warn(moveWords.outdated(folder, path));
  }
  dataFormat.write(folder, rcFormat);
};
