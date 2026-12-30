import { lstat, stat } from 'node:fs/promises';
import { dirname } from 'node:path';

import { isMissing } from '../is-missing.ts';

const isThere = async (looking: Promise<unknown>): Promise<boolean> => {
  try {
    await looking;
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
};

// The link because of which a path is missing: the path itself, or a folder on the way to it, when
// that is a link to something that is not there. Undefined when it is simply missing.
export const deadLink = async (path: string): Promise<string | undefined> => {
  if (await isThere(lstat(path))) return (await isThere(stat(path))) ? undefined : path;
  return dirname(path) === path ? undefined : deadLink(dirname(path));
};
