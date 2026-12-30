import { stat } from 'node:fs/promises';

import { RepoError } from './repo-error.ts';

// Rejects with RepoError if the folder of a session is gone.
export const mustBeThere = async (folder: string): Promise<void> => {
  const found = await stat(folder).catch(() => null);
  if (found?.isDirectory() !== true) {
    throw new RepoError('The folder of this session is no longer on the box.', 'no_folder');
  }
};
