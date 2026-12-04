import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';

import { createEventLog } from './create-event-log.ts';
import { createManagerOps } from './create-manager-ops.ts';
import { createSessionStore } from './create-session-store.ts';
import type { HandlerContext } from './handler-context.ts';
import { openDatabase } from './open-database.ts';

// The manager's open resolves `repo` by name (resolve-repo-name.ts) against a real directory
// tree (repo-name-sources.ts): the top level of reposDir, the repositories of existing sessions,
// and a scan of a plain directory the name points at. Git itself is faked: only the resolution
// is under test.

const repoAt = async (path: string): Promise<string> => {
  await mkdir(join(path, '.git'), { recursive: true });
  return path;
};

const setup = async () => {
  const reposDir = await mkdtemp(join(tmpdir(), 'flux-manager-ops-'));
  onTestFinished(() => rm(reposDir, { recursive: true, force: true }));
  const mono = await repoAt(join(reposDir, 'musqet-mono'));
  const muster = await repoAt(join(reposDir, 'musqet', 'muster'));
  await repoAt(join(reposDir, 'musqet', 'mob', 'musqet-build'));
  // Not looked into: a hidden directory and node_modules.
  await repoAt(join(reposDir, 'musqet', '.cache', 'hidden'));
  await repoAt(join(reposDir, 'musqet', 'node_modules', 'dep'));
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  // `muster` is nested, so the top level does not show it: only this archived session knows it.
  const row = { title: 't', worktree: '/w/old', branch: 'b', base: 'HEAD', harness: 'claude' };
  sessions.create({ ...row, session: 'old', repo: muster, harness: 'claude' });
  sessions.setArchived('old', true);
  const worktrees: string[] = [];
  const ctx = {
    agents: ['claude'],
    worktreesDir: '/w',
    settings: { get: () => ({ reposDir }), getAgents: () => [] },
    git: {
      branches: () => Promise.resolve([]),
      revParse: () => Promise.resolve('abc123'),
      addWorktree: (repo: string) => {
        worktrees.push(repo);
        return Promise.resolve();
      },
    },
    sessions,
    log,
  } as unknown as HandlerContext;
  const ops = createManagerOps(
    () => ctx,
    () => {},
  );
  return { ops, mono, muster, worktrees };
};

const open = { branch: 'f', harness: 'claude' as const };

test('a manager opens a top-level repository by a unique prefix of its name', async () => {
  const { ops, mono, worktrees } = await setup();
  const opened = await ops.openSession({ ...open, repo: 'musqet-m' }, 'mgr');
  expect(opened.repo).toBe(mono);
  expect(worktrees).toEqual([mono]);
});

test('the repository of an archived session is a candidate', async () => {
  const { ops, muster } = await setup();
  const opened = await ops.openSession({ ...open, repo: 'muster' }, 'mgr');
  expect(opened.repo).toBe(muster);
});

test('a plain directory is refused, listing the repositories found in it', async () => {
  const { ops, worktrees } = await setup();
  await expect(ops.openSession({ ...open, repo: 'musqet' }, 'mgr')).rejects.toThrow(
    'pass one of these paths instead: musqet-mono, musqet/mob/musqet-build, musqet/muster',
  );
  expect(worktrees).toEqual([]);
});

test('an unknown name is refused before any worktree is made, the candidates listed', async () => {
  const { ops, worktrees } = await setup();
  await expect(ops.openSession({ ...open, repo: 'nope' }, 'mgr')).rejects.toThrow(
    'known repositories: musqet-mono, musqet/muster',
  );
  expect(worktrees).toEqual([]);
});
