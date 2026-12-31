import { rcFormat } from '@flux/protocol';
import { dirname, join } from 'node:path';

import { holdFolder } from '../hold-folder.ts';
import { StartError } from '../start-error.ts';
import { startTrouble } from '../start-trouble.ts';
import { type AsideFolder, asideFolders } from './aside-folders.ts';
import { dataFormat } from './data-format.ts';
import { moving } from './moving.ts';
import { whatStays } from './what-stays.ts';

// Sets the box in a data folder aside, and puts one back (ADR 0069). Each folder is one from
// `openDataFolder`. Nothing of a box is ever deleted, only what is of none: the number of a format where no
// box is, and the lock in a folder that a box has left.

const held = <T>(folder: string, act: () => T): T => {
  const release = holdFolder(folder);
  try {
    // What was begun before comes first, whatever is asked for now.
    moving.finish(folder);
    return act();
  } catch (error) {
    throw startTrouble(error, folder);
  } finally {
    release();
  }
};

// The same as `set`, for who holds the folder already. With `format`, the folder is then one of this format.
const setHeld = (folder: string, format?: number): string | undefined => {
  if (!whatStays.hasBox(folder)) return undefined;
  const out = asideFolders.next(folder);
  moving.begin(folder, { out, format });
  return join(dirname(folder), out);
};

// Moves all of the box into a new folder beside the data folder, and gives its path, or nothing if there
// is no box. The worktrees and the shared files stay, and the next start there is that of a new box.
// Refuses while a fluxd runs on the folder.
const set = (folder: string): string | undefined => held(folder, () => setHeld(folder));

export interface PutBack {
  // Where the box was that is back in the data folder.
  readonly from: string;
  // Where the one is that was in the data folder until now, if there was one.
  readonly aside: string | undefined;
}

// The one that would come back if none is named. One after the other is looked at, so a damaged one is in the
// way only if it is the one that would come.
const last = (folder: string, format = rcFormat): AsideFolder | undefined =>
  asideFolders
    .all(folder)
    .find(({ path }) => whatStays.hasKey(path) && dataFormat.read(path) === format);

const pick = (folder: string, name: string | undefined): string => {
  const found =
    name === undefined ? last(folder) : asideFolders.all(folder).find((one) => one.name === name);
  if (found === undefined) {
    throw new StartError(
      name === undefined
        ? `beside ${folder} there is no data that was set aside and that this fluxd can read.`
        : `beside ${folder} no data was set aside as ${name}. \`fluxd data\` shows what there is.`,
    );
  }
  if (!whatStays.hasKey(found.path)) {
    throw new StartError(
      `${found.path} has no key of a box in it, so it cannot be put back. Put the key there from a backup first.`,
    );
  }
  const format = dataFormat.read(found.path) ?? rcFormat;
  if (format === rcFormat) return found.name;
  const which = format < rcFormat ? 'an earlier' : 'a later';
  throw new StartError(
    `${found.path} was written by ${which} candidate, and this one cannot read it. With the fluxd that wrote it, \`fluxd data back ${found.name}\` puts it back.`,
  );
};

// Puts back the one of this name, which has this format. For who holds the folder already.
const putBackHeld = (folder: string, back: string, format = rcFormat): PutBack => {
  const out = whatStays.hasBox(folder) ? asideFolders.next(folder) : undefined;
  moving.begin(folder, { out, in: back, format });
  const beside = (one: string): string => join(dirname(folder), one);
  return { from: beside(back), aside: out === undefined ? undefined : beside(out) };
};

// Puts a box back that was set aside: the one of this name, or else the last one that this fluxd can
// read. The box that is in the data folder is set aside in its turn. Refuses while a fluxd runs on the
// folder.
const putBack = (folder: string, name?: string): PutBack =>
  held(folder, () => putBackHeld(folder, pick(folder, name)));

export const aside: {
  set: typeof set;
  setHeld: typeof setHeld;
  last: typeof last;
  putBack: typeof putBack;
  putBackHeld: typeof putBackHeld;
} = { set, setHeld, last, putBack, putBackHeld };
