import { access, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { gitIn } from '../test/git-in.ts';
import { tempRepo } from '../test/temp-repo.ts';
import { createGitService } from './create-git-service.ts';
import { openDatabase } from './open-database.ts';
import { openStores } from './open-stores.ts';
import { sessionLifecycle } from './session-lifecycle.ts';

// A plain archive of merged work takes the worktree (ADR 0063 slice 32) on real git: the log,
// the branch and the listing under Archived stay. A dirty worktree is never removed, merged or
// not, and the archive stands either way. An unarchive re-creates a removed worktree from the
// branch, from origin's when the box's is gone, and is refused when neither is there.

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

test('an unarchive re-creates the removed worktree from the kept branch', async () => {
  const { ctx, worktree } = await setup(true);
  await writeFile(join(worktree, 'done.txt'), 'merged\n');
  gitIn(worktree, ['add', '-A']);
  gitIn(worktree, ['-c', 'user.email=t@x', '-c', 'user.name=t', 'commit', '-qm', 'done']);
  await sessionLifecycle.archive(ctx, { session: 's1' });
  expect(await there(worktree)).toBe(false);
  await sessionLifecycle.unarchive(ctx, 's1');
  expect(await there(join(worktree, 'done.txt'))).toBe(true);
  expect(gitIn(worktree, ['branch', '--show-current']).trim()).toBe('flux/s1');
  expect(ctx.sessions.get('s1').archived).toBe(false);
});

test("with the box's branch gone it comes back from origin's", async () => {
  const { ctx, repo, worktree } = await setup(true);
  const origin = `${repo}-origin.git`;
  gitIn(repo, ['clone', '-q', '--bare', repo, origin]);
  gitIn(repo, ['remote', 'add', 'origin', origin]);
  gitIn(worktree, ['push', '-q', 'origin', 'flux/s1']);
  await sessionLifecycle.archive(ctx, { session: 's1' });
  gitIn(repo, ['branch', '-D', 'flux/s1']);
  gitIn(repo, ['update-ref', '-d', 'refs/remotes/origin/flux/s1']);
  await sessionLifecycle.unarchive(ctx, 's1');
  expect(gitIn(worktree, ['branch', '--show-current']).trim()).toBe('flux/s1');
});

test('with the branch on neither the box nor origin the unarchive is refused', async () => {
  const { ctx, repo, worktree } = await setup(true);
  await sessionLifecycle.archive(ctx, { session: 's1' });
  gitIn(repo, ['branch', '-D', 'flux/s1']);
  await expect(sessionLifecycle.unarchive(ctx, 's1')).rejects.toMatchObject({
    code: 'not_found',
    message: expect.stringMatching(/neither the box nor origin/u),
  });
  expect(await there(worktree)).toBe(false);
  expect(ctx.sessions.get('s1').archived).toBe(true);
});
