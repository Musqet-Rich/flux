import { lstat, stat } from 'node:fs/promises';
import { dirname } from 'node:path';

import { isMissing } from './is-missing.ts';

const isThere = async (looking: Promise<unknown>): Promise<boolean> => {
  try {
    await looking;
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
};

// Whether a path is missing because it, or a folder on the way to it, is a link to something that
// is not there.
export const leadsNowhere = async (path: string): Promise<boolean> => {
  if (await isThere(lstat(path))) return !(await isThere(stat(path)));
  return dirname(path) !== path && leadsNowhere(dirname(path));
};
