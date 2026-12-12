import { mkdir, writeFile } from 'node:fs/promises';
import { expect, test } from 'vitest';

import { tempRepo } from '../test/temp-repo.ts';
import { createAskRegistry } from './create-ask-registry.ts';
import { createGitService } from './create-git-service.ts';
import { openDatabase } from './open-database.ts';
import { openStores } from './open-stores.ts';
import { sessionLifecycle } from './session-lifecycle.ts';
import { waitTarget } from './manager/wait-target.ts';

// A manager's `flux_session_wait` (ADR 0046 § 1) and the archive op, against a real repository
// and the real waits registry: the wait is told only once an archive has succeeded. One refused
// for uncommitted work touches nothing first (#222), so the running session stays running, its
// agent unclosed, and the wait goes on. The supervisor pool is a stand-in that counts closes.

type WaitOptions = Parameters<typeof waitTarget>[0];

const setup = async () => {
  const { root, repo } = await tempRepo();
  const worktreesDir = `${root}/data/worktrees`;
  await mkdir(worktreesDir, { recursive: true });
  const db = openDatabase(':memory:');
  const stores = openStores(db, root, `${root}/data/attachments`);
  const git = createGitService();
  const asks = createAskRegistry();
  const worktree = `${worktreesDir}/s1`;
  await git.addWorktree(repo, worktree, 'flux/s1', 'main');
  const base = await git.revParse(repo, 'main');
  const row = { session: 's1', title: 's1', repo, worktree, branch: 'flux/s1', base };
  stores.sessions.create({ ...row, harness: 'claude' });
  stores.sessions.setState('s1', 'running');
  const closes = { count: 0 };
  const cancelled: string[] = [];
  const ctx = {
    ...stores,
    // The push schedule (ADR 0060 § 2.5): an archive drops the session's waiting pushes.
    pushes: {
      wrote: () => {},
      seen: () => {},
      scripted: () => {},
      cancel: (s: string) => cancelled.push(s),
    },
    git,
    asks,
    worktreesDir,
    closeSupervisor: () => {
      closes.count += 1;
      return Promise.resolve();
    },
    forgetAgentSession: () => {},
  };
  const options = {
    ...stores,
    asks,
    supervisor: () => ({ inFlight: () => ({ turn: [], queued: [] }) }),
  } as unknown as WaitOptions;
  const request = { type: 'session.wait', session: 'mgr', target: 's1', until: 'done' } as const;
  const waiting = waitTarget(options, request, stores.sessions.get('s1'));
  let settled = false;
  void waiting.then(() => {
    settled = true;
    return settled;
  });
  return { ctx, worktree, waiting, closes, cancelled, settled: () => settled };
};

test('a refused archive leaves the wait running; a successful one ends it as archived', async () => {
  const { ctx, worktree, waiting, closes, cancelled, settled } = await setup();
  await writeFile(`${worktree}/dirty.txt`, 'not committed\n');
  await expect(
    sessionLifecycle.archive(ctx, { session: 's1', removeWorktree: true }),
  ).rejects.toMatchObject({ code: 'dirty' });
  expect(ctx.sessions.get('s1').archived).toBe(false);
  expect(ctx.sessions.get('s1').state).toBe('running');
  expect(closes.count).toBe(0);
  expect(settled()).toBe(false);
  expect(cancelled).toEqual([]);
  await sessionLifecycle.archive(ctx, { session: 's1' });
  expect(cancelled).toEqual(['s1']);
  const { outcome, text } = await waiting;
  expect(outcome).toBe('archived');
  expect(text.split('\n').slice(0, 2)).toEqual([
    'ended early: s1 was archived (you waited for done)',
    'state: running (archived)',
  ]);
});
