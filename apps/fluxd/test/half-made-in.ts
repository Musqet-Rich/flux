import { rmSync } from 'node:fs';
import { join } from 'node:path';

import type { DataWorld } from './data-world.ts';

// What a fluxd leaves that was killed while git wrote the files of a worktree: under the name for that, with
// git's own lock on it, and not whole. Gives its folder.
export const halfMadeIn = ({ data, main, given }: DataWorld): string => {
  const session = 'e1234567-89ab-4cde-8f01-23456789abcd';
  const folder = join(data, 'worktrees', `.making-${session}-${crypto.randomUUID()}`);
  given.git(main, 'worktree', 'add', '--quiet', '-b', 'half', folder);
  given.git(main, 'worktree', 'lock', '--reason', 'initializing', folder);
  rmSync(join(folder, 'file.txt'));
  return folder;
};
