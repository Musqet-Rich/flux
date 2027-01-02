import { boxWords } from './box-words.ts';
import { canMend } from './can-mend.ts';
import { checkFolders } from './check-folders.ts';
import { installList } from './install-list.ts';
import { lineOf } from './line-of.ts';
import { lookAtTarget } from './look-at-target.ts';
import type { Places } from './places-in.ts';
import { refuseClosed } from './refuse-closed.ts';
import type { ToInstallFluxd } from './to-install.ts';
import type { Installed } from './what-is-installed.ts';

export interface Way {
  readonly isMend: boolean;
  readonly keepLine: string;
  // What `in-force` says of a fluxd that is mended, if there is one.
  readonly had: ReturnType<typeof canMend>;
}

// What is there of a fluxd already, or how to go on. Only one that an installer put there, by its list,
// is mended, and only by the word for it.
export const lookAtProgramThere = (
  at: ToInstallFluxd,
  places: Places,
  word: string | undefined,
): Way | { already: Installed } => {
  const { home, version, keys } = at;
  checkFolders(home, places);
  const keepLine = lineOf(at, boxWords.keep);
  // Or its list could not be read.
  if (word === boxWords.keep) refuseClosed(places.program);
  if (word === boxWords.keep && installList.read(places.list) !== undefined) {
    return { isMend: true, keepLine, had: canMend({ home, places, version }) };
  }
  const already = lookAtTarget(places, { version, keys, keepLine });
  return already === undefined ? { isMend: false, keepLine, had: undefined } : { already };
};
