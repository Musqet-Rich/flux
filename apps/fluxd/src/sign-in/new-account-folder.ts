import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';

export interface AccountFolder {
  readonly path: string;
  // Only for one that nobody is signed in to, as on a Mac the sign-in itself is not in it.
  readonly remove: () => Promise<void>;
}

// A new folder for one account, open to this user only, so that a sign-in never touches another one.
export const newAccountFolder = async (dataFolder: string): Promise<AccountFolder> => {
  const all = join(dataFolder, 'accounts');
  await mkdir(all, { recursive: true, mode: 0o700 });
  const path = await mkdtemp(join(all, 'a-'));
  return { path, remove: () => rm(path, { recursive: true, force: true }) };
};
