import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { gitWorld, personsClone } from '../../test/git-world.ts';
import { wanted } from '../../test/wanted.ts';

test('submodules stay out, and the note says so', async () => {
  const world = await gitWorld();
  const { git, open } = world;
  const web = world.filled('team/web');
  const main = personsClone(world, web);
  expect((await open().worktree(wanted(web.name))).text).not.toContain('submodules');
  writeFileSync(join(main, '.gitmodules'), '[submodule "sub"]\n\tpath = sub\n\turl = ../sub\n');
  git(main, 'add', '.');
  git(main, 'commit', '--quiet', '-m', 'sub');
  git(main, 'push', '--quiet', 'origin', 'main');
  const { text } = await open().worktree(wanted(web.name, { term: 2 }));
  expect(text).toContain('has submodules. They were not fetched, so their folders are empty.');
});

test('a repo that does not say where it keeps its worktrees gets a sentence about that', async () => {
  const world = await gitWorld();
  const web = world.filled('team/web');
  personsClone(world, web);
  world.before('case "$*" in *--git-common-dir*) exit 1 ;; esac');
  await expect(world.open().worktree(wanted(web.name))).rejects.toThrow('git failed for a reason');
});
