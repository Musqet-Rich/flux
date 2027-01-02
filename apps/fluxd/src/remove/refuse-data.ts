import { existsSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';

import { holdFolder } from '../hold-folder.ts';
import { isBox } from '../is-box.ts';
import { refuseForeign } from '../refuse-foreign.ts';
import { StartError } from '../start-error.ts';
import type { ReadyToRemove } from './look-before-remove.ts';
import { removeWords } from './remove-words.ts';
import { visible } from './visible.ts';

const isIn = (path: string, folder: string): boolean =>
  `${realpathSync.native(path)}${sep}`.startsWith(`${folder}${sep}`);

const stop = (why: string): never => {
  throw new StartError(
    `${why} Nothing was changed. To take away only fluxd itself, type: ${removeWords.typed(false)}`,
  );
};

// Whatever speaks against deleting this data folder, before anything is changed.
export const refuseData = ({ data, box, places }: ReadyToRemove, home: string): void => {
  const shown = visible(data);
  if (!box.isThere) stop(`the data folder ${shown} is not there, so nothing in it can be deleted.`);
  if (!box.isOurs || !(isBox(data) || box.isMoving || box.asideBoxes.length > 0)) {
    stop(`there is no box of fluxd's in ${shown}, so nothing in it is deleted.`);
  }
  if ([home, places.program].some((path) => isIn(path, data))) {
    stop(`the data folder ${shown} has your home folder or the program of fluxd in it.`);
  }
  refuseForeign(data);
  for (const folder of box.asideBoxes) {
    // Somebody may have a fluxd on it as its data folder. Each leaves this file.
    if (existsSync(join(folder, 'fluxd.lock'))) holdFolder(folder)();
  }
};
