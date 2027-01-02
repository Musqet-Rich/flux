import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';

import { inTurn } from '../src/repos/in-turn.ts';
import type { Git } from '../src/repos/open-git.ts';
import { ownWorktrees } from '../src/repos/own-worktrees.ts';
import { worktreeLock } from '../src/repos/worktree-lock.ts';
import { put } from './tried-data.ts';
import { tempFolder } from './temp-folder.ts';

// The place of `only-temp.ts` that changes what git keeps in a repo. It never rejects, so it is seen by what it
// does not do.
const asked = async (repo: string): Promise<number> => {
  const data = await tempFolder();
  const run = vi
    .fn<Git['run']>()
    .mockResolvedValue({ how: 'failed', output: '', said: '', code: 1 });
  const git = { run, hostOf: () => Promise.resolve(''), close: () => {} };
  const folder = join(data, 'worktrees/d1234567-89ab-4cde-8f01-23456789abcd-1');
  put(join(data, 'worktrees/.DS_Store'));
  const its = { git, places: ownWorktrees(data), inTurn: inTurn() };
  await worktreeLock.forget(its, join(repo, '.git/worktrees/one'), folder);
  return run.mock.calls.length;
};

test('git is told nothing of a repo outside the temp folder', async () => {
  expect(existsSync('/flux-no-such-folder')).toBe(false);
  expect(await asked('/flux-no-such-folder')).toBe(0);
  expect(await asked(await tempFolder())).toBe(1);
});
