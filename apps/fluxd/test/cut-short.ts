import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { expect } from 'vitest';

import { gitWorld, type GitWorld, personsClone } from './git-world.ts';

export interface Cut extends GitWorld {
  readonly name: string;
  readonly main: string;
  readonly top: string;
  readonly list: () => string;
}

// A fluxd that was killed before or after git was asked this, as it made a worktree.
export const cutShort = async (asked: string, when: string): Promise<Cut> => {
  const given = await gitWorld();
  const web = given.filled('team/web');
  const main = personsClone(given, web);
  const real = join(given.git(main, '--exec-path'), 'git');
  const first = when === 'after' ? `${real} "$@" >&2;` : '';
  given.before(`case "$*" in *'${asked}'*) ${first} kill -9 $PPID; exit 1 ;; esac`);
  const program = join(import.meta.dirname, 'worktree-until-killed.ts');
  const { signal } = spawnSync(process.execPath, [program, given.data, given.top, web.name], {
    env: given.env,
  });
  expect(signal).toBe('SIGKILL');
  given.before('');
  return {
    ...given,
    name: web.name,
    main,
    list: () => given.git(main, 'worktree', 'list', '--porcelain'),
  };
};
