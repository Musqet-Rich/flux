import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';

import { createEventLog } from './create-event-log.ts';
import { createManagerOps } from './create-manager-ops.ts';
import { createSessionStore } from './create-session-store.ts';
import type { HandlerContext } from './handler-context.ts';
import { openDatabase } from './open-database.ts';
import { sessionLifecycle } from './session-lifecycle.ts';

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
  // A repository outside reposDir, linked in at the top (a candidate, as `repos.list` shows it)
  // and from inside `musqet` (not followed: a nested link could lead anywhere, or loop).
  const elsewhere = await mkdtemp(join(tmpdir(), 'flux-manager-ops-elsewhere-'));
  onTestFinished(() => rm(elsewhere, { recursive: true, force: true }));
  await repoAt(join(elsewhere, 'linked-app'));
  await symlink(join(elsewhere, 'linked-app'), join(reposDir, 'linked-app'));
  await symlink(elsewhere, join(reposDir, 'musqet', 'out'));
  // A bare repository: opened by its path, but not a candidate (`repos.list` does not show it).
  await mkdir(join(reposDir, 'tools.git', 'objects'), { recursive: true });
  await writeFile(join(reposDir, 'tools.git', 'HEAD'), 'ref: refs/heads/main\n');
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
      fetchOrigin: () => Promise.resolve(null),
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
  return { ops, mono, muster, worktrees, reposDir };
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
    /pass one of these paths instead: musqet-mono, musqet\/mob\/musqet-build, musqet\/muster$/u,
  );
  expect(worktrees).toEqual([]);
});

test('an unknown name is refused before any worktree is made, the candidates listed', async () => {
  const { ops, worktrees } = await setup();
  await expect(ops.openSession({ ...open, repo: 'nope' }, 'mgr')).rejects.toThrow(
    /known repositories: linked-app, musqet-mono, musqet\/muster$/u,
  );
  expect(worktrees).toEqual([]);
});

test('a top-level link to a repository elsewhere is named like any other', async () => {
  const { ops, reposDir } = await setup();
  const opened = await ops.openSession({ ...open, repo: 'linked' }, 'mgr');
  expect(opened.repo).toBe(join(reposDir, 'linked-app'));
});

test('a bare repository is opened by its path, as before names were matched', async () => {
  const { ops, reposDir } = await setup();
  const opened = await ops.openSession({ ...open, repo: 'tools.git' }, 'mgr');
  expect(opened.repo).toBe(join(reposDir, 'tools.git'));
});

// The rename reaches devices through the emitting log, its `by` the manager, and the manager is
// told the title as stored.
test('a manager rename is emitted with its by and returns the trimmed title', () => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const row = { title: 't', repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' as const };
  sessions.create({ ...row, session: 'kid', worktree: '/w/kid', opener: 'mgr' });
  const ctx = { sessions, log } as unknown as HandlerContext;
  const emitted: unknown[] = [];
  const ops = createManagerOps(
    () => ctx,
    (event) => {
      emitted.push([event.session, event.type, event.payload]);
    },
  );
  expect(ops.renameSession('kid', ' Fix login ', 'mgr')).toBe('Fix login');
  expect(emitted).toEqual([['kid', 'session.renamed', { title: 'Fix login', by: 'mgr' }]]);
});

// Friction 8(ii): a manager's archive passes who closed it on, and marks the router around it, so
// the router knows the closer while the archive runs.
test("a manager's archive passes its by to the archive, with the router told around it", async () => {
  const calls: unknown[][] = [];
  const archived = vi.spyOn(sessionLifecycle, 'archive').mockImplementation((_ctx, params, by) => {
    calls.push(['archive', params.session, by]);
    return Promise.resolve({});
  });
  onTestFinished(() => {
    archived.mockRestore();
  });
  const router = {
    closing: (session: string, by: string | null) => {
      calls.push(['closing', session, by]);
    },
  };
  const ctx = { router, log: {} } as unknown as HandlerContext;
  await createManagerOps(
    () => ctx,
    () => {},
  ).archiveSession('kid', 'mgr');
  expect(calls).toEqual([
    ['closing', 'kid', 'mgr'],
    ['archive', 'kid', 'mgr'],
    ['closing', 'kid', null],
  ]);
});
