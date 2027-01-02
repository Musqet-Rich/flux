// @full-writes
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { cutShort } from '../../test/cut-short.ts';
import { lockWorld } from '../../test/lock-world.ts';
import { wanted } from '../../test/wanted.ts';

// Another session than the one that `wanted` names.
const session = '11111111-1111-4111-8111-111111111111';
const other = `.making-${session}-22222222-2222-4222-8222-222222222222`;

test('a whole one of a data folder that was moved stays, whatever is made at the old path', async () => {
  const { name, data, before, open, git } = await cutShort('--git-common-dir', 'before');
  before(`case "$*" in *'.git rev-parse'*) exit 1 ;; esac`);
  const { folder } = await open().worktree(wanted(name));
  before('');
  writeFileSync(join(folder, 'new.txt'), 'new');
  git(folder, 'add', 'new.txt');
  renameSync(data, `${data}-moved`);
  mkdirSync(data);
  await open().worktree(wanted(name, { session }));
  const moved = folder.replace(data, `${data}-moved`);
  expect(git(moved, 'status', '--porcelain')).toBe('A  new.txt');
});

test('one that cannot be deleted at once holds up nothing, and goes with a later one', async () => {
  const { data, name, open, list } = await cutShort('worktree add', 'after');
  const top = join(data, 'worktrees');
  const [half = ''] = readdirSync(top);
  const shut = join(top, half, 'shut');
  mkdirSync(shut);
  writeFileSync(join(shut, 'file'), 'half');
  chmodSync(shut, 0o555);
  const repos = open();
  await repos.worktree(wanted(name));
  expect(readdirSync(top)).toContain(half);
  chmodSync(shut, 0o755);
  await repos.worktree(wanted(name, { session }));
  expect(readdirSync(top)).not.toContain(half);
  expect(list()).not.toContain('.making-');
});

test('of a link with such a name only the link goes', async () => {
  const { data, main, name, repos, git } = await lockWorld();
  const top = join(data, 'worktrees');
  git(main, 'worktree', 'add', '--quiet', '--detach', join(top, other));
  renameSync(join(top, other), join(data, 'mine'));
  symlinkSync(join(data, 'mine'), join(top, other));
  await repos.worktree(wanted(name, { session }));
  expect(readdirSync(top)).not.toContain(other);
  expect(existsSync(join(data, 'mine', 'file.txt'))).toBe(true);
});

test('what another data folder is making in the same repo is left alone', async () => {
  const { data, name, open, list } = await cutShort('worktree add', 'after');
  const top = join(data, 'worktrees');
  const [half = ''] = readdirSync(top);
  const beside = open({ folder: `${data}-beside` });
  await beside.worktree(wanted(name));
  expect(existsSync(join(top, half, 'file.txt'))).toBe(true);
  // Also if its folder is not to be seen, as on a disk that is away.
  rmSync(join(top, half), { recursive: true });
  await beside.worktree(wanted(name, { session }));
  expect(list()).toContain(half);
});

test('if the clearing up fails, what is said is why the worktree could not be made', async () => {
  const { data, main, folder, name, repos, git } = await lockWorld();
  const half = join(data, 'worktrees', other);
  git(main, 'worktree', 'add', '--quiet', '--detach', half);
  rmSync(half, { recursive: true });
  const lock = join(git(folder, 'rev-parse', '--absolute-git-dir'), 'locked');
  chmodSync(lock, 0);
  const made = repos.worktree(wanted(name, { session }));
  await expect(made).rejects.toThrow('Flux may not write there on this box');
});
