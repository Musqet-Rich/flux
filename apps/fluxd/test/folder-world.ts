import { execFileSync } from 'node:child_process';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Files } from '../src/files/open-files.ts';
import type { GitWorld } from './git-world.ts';
import { gitWorld } from './git-world.ts';

export interface FolderWorld extends GitWorld {
  // Of the session.
  readonly folder: string;
  // Beside it, with the file `secret`.
  readonly outside: string;
  readonly files: Files;
  // Writes a file in the folder, and the folders above it.
  readonly write: (path: string, text?: string) => void;
}

// A session in a folder of its own, in no repo until a test makes one of it.
export const folderWorld = async (): Promise<FolderWorld> => {
  const world = await gitWorld();
  const [folder, outside] = [join(world.top, 'own'), join(world.top, 'outside')];
  for (const one of [folder, outside]) mkdirSync(one);
  writeFileSync(join(outside, 'secret'), 'hunter2');
  const write: FolderWorld['write'] = (path, text = '') => {
    mkdirSync(join(folder, path, '..'), { recursive: true });
    writeFileSync(join(folder, path), text);
  };
  return { ...world, folder, outside, files: world.open().files, write };
};

// Fills it with all that could lead out of it, or that never ends when it is read.
export const tryToLeadOut = ({ folder, outside, write, git }: FolderWorld): void => {
  for (const repo of ['.', 'deep']) {
    git(folder, 'init', '--quiet', repo);
    write(`${repo}/.git/config`, '[a]\n\ttoken = hunter2');
  }
  symlinkSync(join(outside, 'secret'), join(folder, 'to-file'));
  symlinkSync('../outside', join(folder, 'to-folder'));
  symlinkSync('/dev/zero', join(folder, 'to-device'));
  symlinkSync('.git', join(folder, 'to-git'));
  symlinkSync('deep', join(folder, 'to-deep'));
  symlinkSync('to-itself', join(folder, 'to-itself'));
  execFileSync('mkfifo', [join(folder, 'pipe')]);
};
