import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';

import { sharedFolder } from '../src/files/shared-folder.ts';
import { takeFile } from '../src/files/take-file.ts';
import { openGit } from '../src/repos/open-git.ts';
import type { GitWorld } from './git-world.ts';

export interface TakenFile {
  // In the shared folder.
  readonly name: string;
  readonly bytes: Buffer;
}

interface From {
  // Of the session.
  readonly folder: string;
  readonly isOwn: boolean;
  // Where temporary files are.
  readonly temps: readonly string[];
}

// The file that the agent of a session gives by this path, as it is in the shared folder then.
export const taken = async (
  { env, data, home, top }: GitWorld,
  { folder, isOwn, temps }: From,
  path: string,
): Promise<TakenFile> => {
  const git = openGit({ env });
  onTestFinished(() => {
    git.close();
  });
  const shared = sharedFolder(data);
  const where = { folder, data, home, top, isOwn };
  const from = { git, where, shared, temps, within: 10_000 };
  const given = await takeFile(from, path);
  return { name: given.name, bytes: readFileSync(join(shared.path, given.path)) };
};
