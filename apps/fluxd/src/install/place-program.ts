import { StartError } from '../start-error.ts';
import { programLock } from '../update/program-lock.ts';
import { canPlace } from './can-place.ts';
import type { ToPlaceProgram } from './to-place.ts';
import { fillProgram } from './fill-program.ts';
import { installList } from './install-list.ts';
import { isThere } from './is-there.ts';
import type { Installed } from './what-is-installed.ts';
import { makeFolder } from './make-folder.ts';
import { starterOf } from './starter-of.ts';

// Gives what is installed there already, if anything is, and then has changed nothing.
// `first` is done when nobody else can come between any more, and before anything of fluxd is there.
export const placeProgram = async (
  order: ToPlaceProgram,
  first: () => void,
): Promise<Installed | undefined> => {
  const { home, places, hasService } = order;
  const made = places.folders.filter((folder) => !isThere(folder));
  for (const folder of places.folders) if (folder !== places.bin) makeFolder(folder);
  const release = programLock(places.program);
  if (release === undefined) {
    throw new StartError(
      'Another installation or an update is under way. Wait until it is done, then type the same line again.',
    );
  }
  try {
    // Somebody may have been here since it was looked at.
    const found = canPlace(order);
    if (found !== undefined) return found;
    installList.write({ places, made, home, hasService, starter: starterOf(order) });
    first();
    await fillProgram(order);
    return undefined;
  } finally {
    release();
  }
};
