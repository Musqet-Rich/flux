import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';

import { tempRepo } from '../test/temp-repo.ts';
import { createGitService } from './create-git-service.ts';
import { openDatabase } from './open-database.ts';
import { openStores } from './open-stores.ts';
import { sessionLifecycle } from './session-lifecycle.ts';

// The process registry's part in the lifecycle (ADR 0063 § 14.2): an archive and a delete stop
// the session's processes once the agent is closed, a clear and a restart never do, and a failed
// stop does not keep the session from its archive.

const setup = async (
  stopSession: (session: string) => Promise<void>,
  onClose: (worktree: string) => Promise<void> = () => Promise.resolve(),
) => {
  const { root, repo } = await tempRepo();
  const worktreesDir = join(root, 'data', 'worktrees');
  await mkdir(worktreesDir, { recursive: true });
  const stores = openStores(openDatabase(':memory:'), root, join(root, 'data', 'attachments'));
  const git = createGitService();
  const order: string[] = [];
  const worktree = join(worktreesDir, 's1');
  const ctx = {
    ...stores,
    git,
    worktreesDir,
    closeSupervisor: (session: string) => {
      order.push(`close ${session}`);
      return onClose(worktree);
    },
    forgetAgentSession: () => {},
    processes: {
      stopSession: async (session: string) => {
        order.push(`stop ${session}`);
        await stopSession(session);
      },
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
  return { ctx, order };
};

test('a clear and a restart close the agent only; the archive stops its processes after', async () => {
  const { ctx, order } = await setup(() => Promise.resolve());
  await sessionLifecycle.clear(ctx, 's1');
  await sessionLifecycle.restart(ctx, { session: 's1' });
  expect(order).toEqual(['close s1', 'close s1']);
  await sessionLifecycle.archive(ctx, { session: 's1' });
  expect(order).toEqual(['close s1', 'close s1', 'close s1', 'stop s1']);
});

test('a delete stops them before the worktree goes', async () => {
  const { ctx, order } = await setup(() => Promise.resolve());
  await sessionLifecycle.archive(ctx, { session: 's1', removeWorktree: true, discard: true });
  expect(order).toEqual(['close s1', 'stop s1']);
  expect(ctx.sessions.get('s1').archived).toBe(true);
});

test('a delete refused after the close, the agent having written a file, leaves them running', async () => {
  const { ctx, order } = await setup(
    () => Promise.resolve(),
    (worktree) => writeFile(join(worktree, 'late.txt'), 'written while closing\n'),
  );
  await expect(
    sessionLifecycle.archive(ctx, { session: 's1', removeWorktree: true }),
  ).rejects.toThrow(/uncommitted file/u);
  expect(order).toEqual(['close s1']);
  expect(ctx.sessions.get('s1').archived).toBe(false);
});

test('a failed stop is logged and the archive goes on', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { ctx } = await setup(() => Promise.reject(new Error('ps failed')));
  await sessionLifecycle.archive(ctx, { session: 's1' });
  expect(ctx.sessions.get('s1').archived).toBe(true);
  expect(error).toHaveBeenCalledWith(expect.stringMatching(/stopping its processes failed/u));
  error.mockRestore();
});
