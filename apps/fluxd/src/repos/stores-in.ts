import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { errorCode } from '../error-code.ts';

const namesIn = async (folder: string): Promise<string[]> => {
  try {
    const all = await readdir(folder, { withFileTypes: true });
    return all.filter((one) => one.isDirectory()).map(({ name }) => name);
  } catch (error) {
    // Mostly there are no submodules.
    if (errorCode(error) === 'ENOENT') return [];
    throw error;
  }
};

// Where git keeps the commits of the submodules in this folder, and of those in them. The name of one
// can have a slash. Rejects if some folder cannot be read.
export const storesIn = async (modules: string): Promise<string[]> => {
  const names = await namesIn(modules);
  const isStore = names.includes('objects') && names.includes('refs');
  const next = isStore ? names.filter((name) => name === 'modules') : names;
  const deeper = await Promise.all(next.map((name) => storesIn(join(modules, name))));
  return [...(isStore ? [modules] : []), ...deeper.flat()];
};
