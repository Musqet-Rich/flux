import { expect, test } from 'vitest';

import { createAskRegistry } from './create-ask-registry.ts';
import { openDatabase } from './open-database.ts';
import { openStores } from './open-stores.ts';
import { sessionLifecycle } from './session-lifecycle.ts';

// Deleting a session (an archive that removes its worktree) takes its settled inbox entries
// (ADR 0042 § 7, slice gap G3); a plain archive keeps them. The worktree is already gone, so git
// is only told to prune.

const row = { repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' as const };

const setup = () => {
  const stores = openStores(openDatabase(':memory:'), '/r', '/tmp/flux-delete/attachments');
  stores.sessions.create({
    ...row,
    session: 'm',
    title: 'm',
    worktree: '/r/w/m',
    manager: true,
    chain: true,
  });
  for (const s of ['c', 'k']) {
    stores.sessions.create({ ...row, session: s, title: s, worktree: `/r/w/${s}`, parent: 'm' });
  }
  // `e1` about c, then `e2` about k, each delivered by a wake of its own.
  for (const [id, child] of [
    ['e1', 'c'],
    ['e2', 'k'],
  ] as const) {
    stores.inbox.add({ id, manager: 'm', child, kind: 'done', waking: true, text: id }, () => {});
    const wake = { entries: [id], superseded: [] };
    const seq = stores.log.append('m', { type: 'wake', payload: wake }).seq;
    stores.inbox.start('m', [id], () => seq);
    stores.inbox.settle('m', seq, 'delivered');
  }
  const ctx = {
    ...stores,
    worktreesDir: '/r/w',
    git: { pruneWorktrees: () => Promise.resolve() },
    asks: createAskRegistry(),
    closeSupervisor: () => Promise.resolve(),
    forgetAgentSession: () => {},
  } as unknown as Parameters<typeof sessionLifecycle.archive>[0];
  const ids = (): string[] => stores.inbox.entries('m', ['delivered']).map((e) => e.id);
  return { ctx, ids, stores };
};

test('deleting a session takes its settled inbox entries', async () => {
  const { ctx, ids } = setup();
  await sessionLifecycle.archive(ctx, { session: 'c', removeWorktree: true, discard: true });
  expect(ids()).toEqual(['e2']);
});

test('a plain archive keeps them', async () => {
  const { ctx, ids } = setup();
  await sessionLifecycle.archive(ctx, { session: 'c' });
  expect(ids()).toEqual(['e1', 'e2']);
});

test('deleting a session marks it deleted; a plain archive does not (ADR 0063)', async () => {
  const { ctx, stores } = setup();
  await sessionLifecycle.archive(ctx, { session: 'c', removeWorktree: true, discard: true });
  await sessionLifecycle.archive(ctx, { session: 'k' });
  const listed = new Map(stores.sessions.list().map((s) => [s.session, s]));
  expect(listed.get('c')).toMatchObject({ archived: true, deleted: true });
  expect(listed.get('k')).toMatchObject({ archived: true });
  expect(listed.get('k')).not.toHaveProperty('deleted');
  // Archiving it again keeps the mark.
  await sessionLifecycle.archive(ctx, { session: 'c' });
  expect(stores.sessions.get('c').deleted).toBe(true);
});

test('a delete that fails part way leaves it listed, not deleted', async () => {
  const { ctx, stores } = setup();
  const git = { ...ctx.git, deleteBranch: () => Promise.reject(new Error('git_error')) };
  await expect(
    sessionLifecycle.archive(
      { ...ctx, git },
      { session: 'c', removeWorktree: true, discard: true, deleteBranch: true },
    ),
  ).rejects.toThrow('git_error');
  expect(stores.sessions.get('c')).not.toHaveProperty('deleted');
  expect(stores.sessions.get('c').archived).not.toBe(true);
});
