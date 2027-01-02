import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { lockWorld } from '../../test/lock-world.ts';
import { makeWorktree } from './make-worktree.ts';
import { openGit } from './open-git.ts';
import { ownWorktrees } from './own-worktrees.ts';
import { type LockParts, worktreeLock } from './worktree-lock.ts';

test('making one and having one forgotten take turns, also with the git folder elsewhere', async () => {
  const { home, top, data, env, git, name } = await lockWorld();
  const repo = join(top, 'apart');
  mkdirSync(join(home, 'gits'));
  const apart = `--separate-git-dir=${join(home, 'gits', 'apart.git')}`;
  git(top, 'clone', '--quiet', apart, `https://${name}`, repo);
  const turns: string[] = [];
  const parts: LockParts = {
    git: openGit({ env }),
    places: ownWorktrees(data),
    inTurn: (turn, step) => {
      turns.push(turn);
      return step();
    },
  };
  const path = parts.places.pathOf('11111111-1111-4111-8111-111111111111', 1);
  await makeWorktree(parts, { path, repo: { folder: repo }, branch: 'main', tag: 'apart' });
  rmSync(path, { recursive: true });
  await worktreeLock.forgetLost(parts, path);
  const common = join(home, 'gits', 'apart.git');
  expect(turns).toEqual([common, common]);
});
