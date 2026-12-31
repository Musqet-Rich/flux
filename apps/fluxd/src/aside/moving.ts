import { chmodSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { holdFolder } from '../hold-folder.ts';
import { StartError } from '../start-error.ts';
import { dataFormat } from './data-format.ts';
import { moveFiles } from './move-files.ts';
import type { Move } from './move-mark.ts';
import { moveMark } from './move-mark.ts';
import { moveTrouble } from './move-trouble.ts';
import { refuseOtherDisks } from './refuse-other-disks.ts';
import { whatStays } from './what-stays.ts';

// Moves a box out of the data folder, another one into it, or both, one file after the other. What is
// under way is in the file `moving`, which is there before the first is moved and goes after the last.
// As long as it is there no box is opened, and whoever comes next goes on where it stopped. So a box is
// never half in one place when somebody uses it.

const goBack = (folder: string, out: string): void => {
  if (moveFiles.isThere(out)) {
    moveFiles.all(out, folder);
    moveFiles.removeEmpty(out);
  }
  moveMark.remove(folder);
};

const goOut = (folder: string, out: string): void => {
  try {
    moveFiles.makeFolder(out);
    moveFiles.all(folder, out);
  } catch (error) {
    // A box that cannot go stays whole where it was, and can be started.
    try {
      goBack(folder, out);
    } catch {
      // Then the mark is still there. Why it could not go is what counts.
    }
    throw error;
  }
};

// It may have been open to others where it was, and a start looks at that before the box comes.
const closeKey = (folder: string): void => {
  const key = join(folder, 'key');
  if (statSync(key).mode % 0o100 !== 0) chmodSync(key, 0o600);
};

const comeIn = (from: string, folder: string): void => {
  if (moveFiles.isThere(from)) {
    dataFormat.makeWay(folder, from);
    moveFiles.all(from, folder);
  }
  if (!whatStays.hasKey(folder)) {
    throw new StartError(
      `the box in ${from} was being put back into ${folder}, but its key is in neither of them. Put ${from} back where it was and start fluxd again. If it is gone for good, delete ${moveMark.pathIn(folder)} and move what is in ${folder}, but for \`worktrees\` and \`files\`, to another place.`,
    );
  }
  closeKey(folder);
  if (!moveFiles.isThere(from)) return;
  for (const name of ['fluxd.lock', 'fluxd.lock-journal']) {
    rmSync(join(from, name), { force: true });
  }
  moveFiles.removeEmpty(from);
};

// Does something while no fluxd can run on the folder that the box is to come from.
const holdingIn = (folder: string, move: Move, act: () => void): void => {
  const from = move.in === undefined ? undefined : join(dirname(folder), move.in);
  const release = from !== undefined && moveFiles.isThere(from) ? holdFolder(from) : undefined;
  try {
    act();
  } catch (error) {
    throw moveTrouble(error, folder, move);
  } finally {
    release?.();
  }
};

const goOn = (folder: string, move: Move): void => {
  const { format } = move;
  const beside = (name: string): string => join(dirname(folder), name);
  if (move.out !== undefined) {
    goOut(folder, beside(move.out));
    // From here on what is in the folder is what has come.
    if (move.in !== undefined || format !== undefined) {
      moveMark.write(folder, { in: move.in, gone: move.out, format });
    }
  }
  if (move.in !== undefined) comeIn(beside(move.in), folder);
  if (format !== undefined) dataFormat.write(folder, format);
  moveMark.remove(folder);
};

// Does what the mark says, from wherever it stopped. Gives what that was, or nothing if there is none.
// Only for who holds the folder.
const finish = (folder: string): Move | undefined => {
  const move = moveMark.read(folder);
  if (move === undefined) return undefined;
  holdingIn(folder, move, () => {
    goOn(folder, move);
  });
  return move;
};

// Only for who holds the folder, and if nothing is under way.
const begin = (folder: string, move: Move): void => {
  holdingIn(folder, move, () => {
    if (move.out !== undefined) refuseOtherDisks.out(folder);
    if (move.in !== undefined) {
      refuseOtherDisks.in(join(dirname(folder), move.in), folder);
    }
    if (!whatStays.hasBox(folder)) dataFormat.refuseOther(folder);
    moveMark.write(folder, move);
    goOn(folder, move);
  });
};

export const moving: { begin: typeof begin; finish: typeof finish } = { begin, finish };
