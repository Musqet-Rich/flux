import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename } from 'node:path';

import { diskSteps } from './disk-steps.ts';

// Moves a box, and from the move of its key on nothing gets to the disk any more, as if the machine had
// stopped there: right before the key goes, or right after it. The key goes last of a box. With two boxes in
// it, `which` says the key of which.
export const cutAtKey = (act: () => unknown, isMoved: boolean, which = 1): void => {
  let [keys, isOver] = [0, false];
  const end = diskSteps(
    ['openSync', 'writeFileSync', 'mkdirSync', 'renameSync', 'rmSync', 'rmdirSync', 'closeSync'],
    () => {
      if (isOver) throw Object.assign(new TypeError('cut off'), { code: 'EIO' });
    },
  );
  const rename = fs.renameSync;
  fs.renameSync = (from, to) => {
    const isKey = basename(String(from)) === 'key';
    if (isKey) keys += 1;
    const isIt = isKey && keys === which;
    if (isIt && !isMoved) isOver = true;
    rename(from, to);
    if (isIt) isOver = true;
  };
  syncBuiltinESMExports();
  try {
    act();
  } catch (error) {
    if (!isOver) throw error;
  } finally {
    end();
  }
};
