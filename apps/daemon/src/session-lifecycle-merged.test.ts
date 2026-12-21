import { access, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { tempRepo } from '../test/temp-repo.ts';
import { createGitService } from './create-git-service.ts';
import { openDatabase } from './open-database.ts';
import { openStores } from './open-stores.ts';
import { sessionLifecycle } from './session-lifecycle.ts';

// A plain archive of merged work takes the worktree (ADR 0063 slice 32) on real git: the log,
// the branch and the listing under Archived stay. A dirty worktree is never removed, merged or
// not, and the archive stands either way.

const there = (path: string): Promise<boolean> =>
  access(path)
    .then(() => true)
    .catch(() => false);

const setup = async (merged: boolean) => {
  const { root, repo } = await tempRepo();
  const worktreesDir = join(root, 'data', 'worktrees');
  await mkdir(worktreesDir, { recursive: true });
  const stores = openStores(openDatabase(':memory:'), root, join(root, 'data', 'attachments'));
  const git = createGitService();
  const worktree = join(worktreesDir, 's1');
  const asked: string[] = [];
  const ctx = {
    ...stores,
    git,
    worktreesDir,
    closeSupervisor: () => Promise.resolve(),
    forgetAgentSession: () => {},
    mergedWorktree: (record: { session: string }) => {
      asked.push(record.session);
      return Promise.resolve(merged);
    },
  };
  await git.addWorktree(repo, worktree, 'flux/s1', 'main');
  const base = await git.revParse(repo, 'main');
  stores.sessions.create({
    session: 's1',
    title: 's1',
    repo,
    worktree,
    branch: 'flux/s1',
    base,
    harness: 'claude',
  });
  stores.log.append('s1', { type: 'msg.user', payload: { text: 'hi' } });
  return { ctx, git, repo, worktree, asked };
};

test('archiving a merged session removes its worktree and keeps its log and branch', async () => {
  const { ctx, git, repo, worktree, asked } = await setup(true);
  await sessionLifecycle.archive(ctx, { session: 's1' });
  expect(asked).toEqual(['s1']);
  expect(await there(worktree)).toBe(false);
  expect(await git.branches(repo)).toContain('flux/s1');
  expect(ctx.log.read('s1', 0).events).toHaveLength(1);
  const record = ctx.sessions.get('s1');
  expect(record.archived).toBe(true);
  // Listed under Archived, where the operator can still delete it; not deleted.
  expect(record.deleted).toBeUndefined();
});

test('a dirty worktree is never removed, and the archive stands', async () => {
  const { ctx, worktree } = await setup(true);
  await writeFile(join(worktree, 'notes.txt'), 'unsaved\n');
  await sessionLifecycle.archive(ctx, { session: 's1' });
  expect(await there(join(worktree, 'notes.txt'))).toBe(true);
  expect(ctx.sessions.get('s1').archived).toBe(true);
});

test('work not merged keeps the worktree', async () => {
  const { ctx, worktree } = await setup(false);
  await sessionLifecycle.archive(ctx, { session: 's1' });
  expect(await there(worktree)).toBe(true);
});

test('a delete does not ask: the operator already chose', async () => {
  const { ctx, worktree, asked } = await setup(false);
  await sessionLifecycle.archive(ctx, { session: 's1', removeWorktree: true });
  expect(asked).toEqual([]);
  expect(await there(worktree)).toBe(false);
  expect(ctx.sessions.get('s1').deleted).toBe(true);
});
