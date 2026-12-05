import { expect, test } from 'vitest';

import { createEventLog } from './create-event-log.ts';
import { createSessionStore } from './create-session-store.ts';
import { createSettingsStore } from './create-settings-store.ts';
import { DaemonError } from './daemon-error.ts';
import type { HandlerContext } from './handler-context.ts';
import { openDatabase } from './open-database.ts';
import { sessionCreateOps } from './session-create-ops.ts';

// ADR 0042 § 1: a session is `chain` when its Agent is in `chainAgents` and the chain gate is on,
// resolved at create and persisted; a `chain` session on a harness other than Claude is refused.
// The tree rules (tree/) place it: one root, only the field marshal opens a `chain` Agent, and a
// `chain` opener becomes the child's parent.

const context = (chainGate: boolean) => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const settings = createSettingsStore({ db, reposDir: '/r' });
  settings.setAgents([
    { name: 'marshal', manager: true },
    { name: 'boss', manager: true },
    { name: 'worker' },
  ]);
  // Written straight to the store, stale: `worker` has manager off, which settings.set would drop.
  settings.setChainAgents(['marshal', 'worker']);
  const worktrees: string[] = [];
  const removed: string[] = [];
  const branches: string[] = [];
  // Set to make the cleanup's worktree removal fail.
  const removeFails = { on: false };
  const ctx = {
    chainGate,
    agents: ['claude', 'pi'],
    worktreesDir: '/w',
    git: {
      branches: () => Promise.resolve(branches),
      revParse: () => Promise.resolve('abc123'),
      fetchOrigin: () => Promise.resolve(null),
      addWorktree: (_repo: string, worktree: string) => {
        worktrees.push(worktree);
        return Promise.resolve();
      },
      removeWorktree: (_repo: string, worktree: string) => {
        removed.push(worktree);
        return removeFails.on
          ? Promise.reject(new DaemonError('git_error', 'worktree is locked'))
          : Promise.resolve();
      },
      deleteBranch: (_repo: string, branch: string) => {
        removed.push(branch);
        return Promise.resolve();
      },
    },
    sessions,
    settings,
    log,
  } as unknown as HandlerContext;
  return { ctx, sessions, worktrees, removed, branches, removeFails };
};

const params = { repo: 'app', branch: 'feat', harness: 'claude' as const };
// A session row written straight to the store, for an opener the test needs to exist.
const row = { title: 't', repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' as const };

test('with the gate on a chain manager Agent makes a persisted chain session; others are not', async () => {
  const { ctx, sessions } = context(true);
  const chain = await sessionCreateOps.fromParams(ctx, { ...params, agent: 'marshal' });
  const plain = await sessionCreateOps.fromParams(ctx, { ...params, agent: 'worker' });
  expect(chain.chain).toBe(true);
  expect(sessions.get(chain.session)).toMatchObject({ manager: true, chain: true });
  // `worker` is on the stale list but not a manager, so it never makes a chain session.
  expect(plain).not.toHaveProperty('chain');
  expect(sessions.get(plain.session)).not.toHaveProperty('chain');
});

// Only the field marshal may open a `chain` Agent (§ 1); a plain manager's opener is not `chain`.
test('with the gate on a plain manager opening a chain Agent is refused before a worktree', () => {
  const { ctx, sessions, worktrees } = context(true);
  sessions.create({ ...row, session: 'boss', worktree: '/w/boss', manager: true });
  expect(() => sessionCreateOps.fromParams(ctx, { ...params, agent: 'marshal' }, 'boss')).toThrow(
    /only the field marshal/u,
  );
  expect(worktrees).toEqual([]);
});

test('the field marshal opens a general, and each sets its child’s parent', async () => {
  const { ctx, sessions } = context(true);
  const fm = await sessionCreateOps.fromParams(ctx, { ...params, agent: 'marshal' });
  const gen = await sessionCreateOps.fromParams(ctx, { ...params, agent: 'marshal' }, fm.session);
  expect(gen).toMatchObject({ chain: true, parent: fm.session });
  const cap = await sessionCreateOps.fromParams(ctx, params, gen.session);
  expect(sessions.get(cap.session)).toMatchObject({ parent: gen.session, opener: gen.session });
  // A general may not open a general.
  expect(() =>
    sessionCreateOps.fromParams(ctx, { ...params, agent: 'marshal' }, gen.session),
  ).toThrow(/only the field marshal/u);
});

test('a second field marshal is refused until the first is archived', async () => {
  const { ctx, sessions, worktrees } = context(true);
  const fm = await sessionCreateOps.fromParams(ctx, { ...params, agent: 'marshal' });
  expect(() => sessionCreateOps.fromParams(ctx, { ...params, agent: 'marshal' })).toThrow(
    expect.objectContaining({ code: 'conflict' }),
  );
  expect(worktrees).toHaveLength(1);
  sessions.setArchived(fm.session, true);
  await expect(
    sessionCreateOps.fromParams(ctx, { ...params, agent: 'marshal' }),
  ).resolves.toMatchObject({ chain: true });
});

test('a chain manager may not open a plain manager, nor a ninth live child', async () => {
  const { ctx } = context(true);
  const fm = await sessionCreateOps.fromParams(ctx, { ...params, agent: 'marshal' });
  expect(() => sessionCreateOps.fromParams(ctx, { ...params, agent: 'boss' }, fm.session)).toThrow(
    /plain manager/u,
  );
  const open = (): Promise<unknown> => sessionCreateOps.fromParams(ctx, params, fm.session);
  await Promise.all(Array.from({ length: 8 }, () => open()));
  expect(open).toThrow(/already has 8 children/u);
});

// The operator may create a session under a manager (§ 1), a general under the field marshal
// included; a plain manager Agent with a `parent` is refused, and so is any `parent` with the gate
// off, before a worktree is made.
test('the operator’s create with a parent places it by the tree rules', async () => {
  const { ctx, worktrees } = context(true);
  const fm = await sessionCreateOps.fromParams(ctx, { ...params, agent: 'marshal' });
  const gen = await sessionCreateOps.fromParams(ctx, {
    ...params,
    agent: 'marshal',
    parent: fm.session,
  });
  expect(gen).toMatchObject({ chain: true, parent: fm.session });
  const cap = await sessionCreateOps.fromParams(ctx, { ...params, parent: gen.session });
  expect(cap).toMatchObject({ parent: gen.session });
  expect(cap).not.toHaveProperty('chain');
  expect(() =>
    sessionCreateOps.fromParams(ctx, { ...params, agent: 'boss', parent: fm.session }),
  ).toThrow(/plain manager/u);
  expect(() => sessionCreateOps.fromParams(ctx, { ...params, parent: cap.session })).toThrow(
    /not a live chain manager/u,
  );
  expect(worktrees).toHaveLength(3);
  const off = context(false);
  expect(() => sessionCreateOps.fromParams(off.ctx, { ...params, parent: fm.session })).toThrow(
    /not switched on/u,
  );
  expect(off.worktrees).toEqual([]);
});

test('with the gate off a manager’s open sets no parent', async () => {
  const { ctx, sessions } = context(false);
  sessions.create({ ...row, session: 'boss', worktree: '/w/boss', manager: true });
  const summary = await sessionCreateOps.fromParams(ctx, { ...params, agent: 'marshal' }, 'boss');
  expect(summary).not.toHaveProperty('parent');
  expect(summary).not.toHaveProperty('chain');
});

test('with the gate on a chain session on another harness is refused before a worktree', () => {
  const { ctx, worktrees } = context(true);
  // Thrown while resolving, as an unknown Agent name is, before the create starts.
  expect(() =>
    sessionCreateOps.fromParams(ctx, { ...params, harness: 'pi', agent: 'marshal' }),
  ).toThrow(expect.objectContaining({ code: 'bad_params' }));
  expect(worktrees).toEqual([]);
});

test('with the gate off a listed Agent opens an ordinary session, on any harness', async () => {
  const { ctx, sessions } = context(false);
  const summary = await sessionCreateOps.fromParams(ctx, { ...params, agent: 'marshal' });
  expect(summary).not.toHaveProperty('chain');
  expect(sessions.get(summary.session)).not.toHaveProperty('chain');
  const pi = await sessionCreateOps.fromParams(ctx, { ...params, harness: 'pi', agent: 'marshal' });
  expect(pi).not.toHaveProperty('chain');
});

// Both pass the first check before either inserts; the re-check just before the insert refuses the
// second, and its worktree is taken back, with its branch only when the create made it.
test.each([
  { existing: [], deleted: ['feat'] },
  { existing: ['feat'], deleted: [] },
])(
  'two concurrent field marshal creates make one root and one conflict (branches $existing)',
  async ({ existing, deleted }) => {
    const { ctx, sessions, worktrees, removed, branches } = context(true);
    branches.push(...existing);
    const results = await Promise.allSettled([
      sessionCreateOps.fromParams(ctx, { ...params, agent: 'marshal' }),
      sessionCreateOps.fromParams(ctx, { ...params, agent: 'marshal' }),
    ]);
    expect(results.map((r) => r.status).toSorted()).toEqual(['fulfilled', 'rejected']);
    expect(results).toContainEqual(
      expect.objectContaining({ reason: expect.objectContaining({ code: 'conflict' }) }),
    );
    expect(sessions.list()).toHaveLength(1);
    expect(worktrees).toHaveLength(2);
    expect(removed).toEqual([worktrees[1], ...deleted]);
  },
);

test('a failed cleanup step is logged, the next still runs, and the caller gets the conflict', async () => {
  const { ctx, worktrees, removed, removeFails } = context(true);
  removeFails.on = true;
  const results = await Promise.allSettled([
    sessionCreateOps.fromParams(ctx, { ...params, agent: 'marshal' }),
    sessionCreateOps.fromParams(ctx, { ...params, agent: 'marshal' }),
  ]);
  expect(results[1]).toMatchObject({ reason: { code: 'conflict' } });
  expect(removed).toEqual([worktrees[1], 'feat']);
});
