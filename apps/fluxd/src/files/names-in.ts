import { opendir } from 'node:fs/promises';

import { pathText } from '../changes/path-text.ts';
import type { Named } from './first-of.ts';
import type { Found } from './in-folder.ts';
import { inFolder } from './in-folder.ts';
import { shownNames } from './shown-names.ts';

// Some have hundreds of thousands. All that is looked at is in memory for a moment.
const mostLookedAt = 20_000;

// What there is in this folder, but for what is never shown.
export const namesIn = async ({
  path,
  inRepo,
  home,
}: Found): Promise<{ names: Named[]; isCut: boolean }> => {
  const names: Named[] = [];
  const folder = await opendir(Buffer.from(path, 'latin1'), { encoding: 'latin1' });
  for await (const entry of folder) {
    if (names.length === mostLookedAt) return { names, isCut: true };
    const { name } = entry;
    if (!inFolder.isGit(name) && (inRepo || shownNames.isShown(path, name, home))) {
      names.push({ name, text: pathText.text(name), isFolder: entry.isDirectory() });
    }
  }
  return { names, isCut: false };
};
