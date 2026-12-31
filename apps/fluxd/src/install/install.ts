import { boxText } from './box-text.ts';
import { boxWords } from './box-words.ts';
import { finishInstall } from './finish-install.ts';
import { loadRelease } from './load-release.ts';
import { lookFirst } from './look-first.ts';
import { mayBeOlder } from './may-be-older.ts';
import { placesIn } from './places-in.ts';
import { putInPlace } from './put-in-place.ts';
import { sayThere } from './say-there.ts';
import type { ToInstallFluxd } from './to-install.ts';

// Installs fluxd for this user, or says why not and what to do. Gives the exit code, and throws a
// StartError if it stops before all of it is there.
export const install = async (at: ToInstallFluxd): Promise<number> => {
  const { home, version, temp, print, keys } = at;
  const hasService = at.platform === 'darwin';
  const ready = await lookFirst(at);
  if ('already' in ready) return sayThere(at, placesIn(home), ready.already);
  const { places, env, box, word, isMend, keepLine, had } = ready;
  const older = isMend ? mayBeOlder(places, version, had) : undefined;
  if (older !== undefined) print(older);

  print(`Loading fluxd ${version} …`);
  const { release, folder: loaded } = await loadRelease({ ...at, into: temp });
  const isAside = box.isBox && word === boxWords.aside;
  const other = await putInPlace({
    env,
    home,
    places,
    release,
    loaded,
    keys,
    hasService,
    isAside,
    isMend,
    keepLine,
  });
  if (other !== undefined) return sayThere(at, places, other);
  if (!box.isBox && box.unsaved.length > 0) print(boxText.staying(box));
  return finishInstall(at, places, box.isBox && word === boxWords.keep);
};
