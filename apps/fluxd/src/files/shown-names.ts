import { realpath } from 'node:fs/promises';
import { basename, relative, sep } from 'node:path';

import type { PathBytes } from '../changes/path-text.ts';
import { pathText } from '../changes/path-text.ts';
import { isLookedInto } from '../repos/is-looked-into.ts';

// Outside a repo nothing says what is to be left out, and in a home folder there are keys and
// sign-ins. So the same names are passed over there as in the search for repos.
const isShown = (folder: PathBytes, name: PathBytes, home: PathBytes): boolean =>
  isLookedInto(pathText.text(name), { top: folder, home });

// The same for one that was asked for. A disk may take another name for it as well.
const isShownAs = async (folder: PathBytes, name: PathBytes, home: PathBytes): Promise<boolean> => {
  if (!isShown(folder, name, home)) return false;
  const real = await realpath(Buffer.from(`${folder}/${name}`, 'latin1'), { encoding: 'latin1' });
  return isShown(folder, basename(real), home);
};

// Whether a folder, by its real path, is in none that is passed over, nor one itself. Where the home
// folder is does not count.
const isInShown = (folder: PathBytes, home: PathBytes): boolean => {
  const from = `${folder}/`.startsWith(`${home}/`) ? home : '/';
  const parts = relative(from, folder)
    .split(sep)
    .filter((part) => part !== '');
  return parts.every((name, at) => isShown([from, ...parts.slice(0, at)].join('/'), name, home));
};

export const shownNames: {
  isShown: typeof isShown;
  isShownAs: typeof isShownAs;
  isInShown: typeof isInShown;
} = { isShown, isShownAs, isInShown };
