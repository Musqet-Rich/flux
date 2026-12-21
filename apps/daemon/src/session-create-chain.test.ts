import type { SessionSummary } from '@flux/protocol';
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
// The tree rules (tree/) place it: one root, and a `chain` opener becomes the child's parent, with
// the role its depth gives (ADR 0063 § 1): the Director opens Leads, a Lead opens Builders.

const context = (chainGate: boolean) => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const settings = createSettingsStore({ db, reposDir: '/r' });
  settings.setAgents([
    { name: 'director', manager: true },
    { name: 'boss', manager: true },
    { name: 'worker' },
  ]);
  // Written straight to the store, stale: `worker` has manager off, which settings.set would drop.
  settings.setChainAgents(['director', 'worker']);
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
  const chain = await sessionCreateOps.fromParams(ctx, { ...params, agent: 'director' });
  const plain = await sessionCreateOps.fromParams(ctx, { ...params, agent: 'worker' });
  expect(chain.chain).toBe(true);
  expect(sessions.get(chain.session)).toMatchObject({ manager: true, chain: true });
  // `worker` is on the stale list but not a manager, so it never makes a chain session.
  expect(plain).not.toHaveProperty('chain');
  expect(sessions.get(plain.session)).not.toHaveProperty('chain');
});

// Only the Director opens a `chain` session (ADR 0063 § 1); a plain manager's opener is not `chain`.
test('with the gate on a plain manager opening a chain Agent is refused before a worktree', () => {
  const { ctx, sessions, worktrees } = context(true);
  sessions.create({ ...row, session: 'boss', worktree: '/w/boss', manager: true });
  expect(() => sessionCreateOps.fromParams(ctx, { ...params, agent: 'director' }, 'boss')).toThrow(
    /only the Director opens a chain agent/u,
  );
  expect(worktrees).toEqual([]);
});

// Each tree open logs one `open` on the parent's log: the operator's info card (ADR 0063 § 1.4).
const opens = (ctx: HandlerContext, session: string) =>
  ctx.log
    .read(session, 0)
    .events.filter((e) => e.type === 'open')
    .map((e) => e.payload);

test('the role follows the depth: the Director opens Leads, a Lead opens Builders', async () => {
  const { ctx, sessions, worktrees } = context(true);
  const fm = await sessionCreateOps.fromParams(ctx, { ...params, agent: 'director' });
  // No Agent named, yet under the Director it is a Lead, with the manager tools.
  const lead = await sessionCreateOps.fromParams(ctx, params, fm.session);
  expect(lead).toMatchObject({ chain: true, manager: true, parent: fm.session, tier: 'lead' });
  // A chain manager Agent named, yet under a Lead it is a Builder, with none.
  const cap = await sessionCreateOps.fromParams(
    ctx,
    { ...params, agent: 'director' },
    lead.session,
  );
  expect(cap).toMatchObject({ parent: lead.session, tier: 'builder' });
  expect(sessions.get(cap.session)).not.toHaveProperty('manager');
  expect(sessions.get(cap.session)).not.toHaveProperty('chain');
  expect(sessions.get(cap.session)).toMatchObject({ opener: lead.session });
  expect(opens(ctx, fm.session)).toEqual([
    expect.objectContaining({ session: lead.session, tier: 'lead', by: fm.session }),
  ]);
  expect(opens(ctx, lead.session)).toEqual([
    expect.objectContaining({ session: cap.session, tier: 'builder', by: lead.session }),
  ]);
  expect(opens(ctx, cap.session)).toEqual([]);
  // A Lead needs Claude's Stop hook, so the Director's open on pi is refused before a worktree.
  const made = worktrees.length;
  expect(() => sessionCreateOps.fromParams(ctx, { ...params, harness: 'pi' }, fm.session)).toThrow(
    /a Lead must run on claude/u,
  );
  expect(worktrees).toHaveLength(made);
});

test('a second Director is refused until the first is archived', async () => {
  const { ctx, sessions, worktrees } = context(true);
  const fm = await sessionCreateOps.fromParams(ctx, { ...params, agent: 'director' });
  expect(() => sessionCreateOps.fromParams(ctx, { ...params, agent: 'director' })).toThrow(
    expect.objectContaining({ code: 'conflict' }),
  );
  expect(worktrees).toHaveLength(1);
  sessions.setArchived(fm.session, true);
  await expect(
    sessionCreateOps.fromParams(ctx, { ...params, agent: 'director' }),
  ).resolves.toMatchObject({ chain: true });
});

// The id of the `i`th session opened, for one of a batch the test archives.
const nth = (opened: SessionSummary[], i: number): string => opened[i]?.session ?? '';

test('the ninth live Lead and the ninth live Builder are refused, and an archive frees a place', async () => {
  const { ctx, sessions } = context(true);
  const fm = await sessionCreateOps.fromParams(ctx, { ...params, agent: 'director' });
  const under = (parent: string) => (): Promise<SessionSummary> =>
    sessionCreateOps.fromParams(ctx, params, parent);
  const leads = await Promise.all(Array.from({ length: 8 }, under(fm.session)));
  expect(under(fm.session)).toThrow(/already has 8 live Leads/u);
  const lead = nth(leads, 0);
  const builders = await Promise.all(Array.from({ length: 8 }, under(lead)));
  expect(under(lead)).toThrow(/already has 8 live Builders/u);
  sessions.setArchived(nth(builders, 0), true);
  await expect(under(lead)()).resolves.toMatchObject({ tier: 'builder' });
  sessions.setArchived(nth(leads, 1), true);
  await expect(under(fm.session)()).resolves.toMatchObject({ tier: 'lead' });
});

// The operator may create a session under a manager (§ 1), with the role that parent's depth gives
// (ADR 0063 § 1), whatever Agent it names; a `parent` that is no live chain manager is refused,
// and so is any `parent` with the gate off, before a worktree is made.
test('the operator’s create with a parent places it by the tree rules', async () => {
  const { ctx, worktrees } = context(true);
  const fm = await sessionCreateOps.fromParams(ctx, { ...params, agent: 'director' });
  const gen = await sessionCreateOps.fromParams(ctx, { ...params, parent: fm.session });
  expect(gen).toMatchObject({ chain: true, parent: fm.session, tier: 'lead' });
  // The operator's open is an info card on the parent too, with no `by`.
  expect(opens(ctx, fm.session)).toEqual([
    {
      session: gen.session,
      title: 'feat',
      tier: 'lead',
      repo: '/r/app',
      branch: 'feat',
      harness: 'claude',
    },
  ]);
  const cap = await sessionCreateOps.fromParams(ctx, { ...params, parent: gen.session });
  expect(cap).toMatchObject({ parent: gen.session });
  expect(cap).not.toHaveProperty('chain');
  // A plain manager Agent under a Lead is a Builder.
  const boss = await sessionCreateOps.fromParams(ctx, {
    ...params,
    agent: 'boss',
    parent: gen.session,
  });
  expect(boss).not.toHaveProperty('manager');
  expect(() => sessionCreateOps.fromParams(ctx, { ...params, parent: cap.session })).toThrow(
    /not a live chain manager/u,
  );
  expect(worktrees).toHaveLength(4);
  const off = context(false);
  expect(() => sessionCreateOps.fromParams(off.ctx, { ...params, parent: fm.session })).toThrow(
    /not switched on/u,
  );
  expect(off.worktrees).toEqual([]);
});

test('with the gate off a manager’s open sets no parent', async () => {
  const { ctx, sessions } = context(false);
  sessions.create({ ...row, session: 'boss', worktree: '/w/boss', manager: true });
  const summary = await sessionCreateOps.fromParams(ctx, { ...params, agent: 'director' }, 'boss');
  expect(summary).not.toHaveProperty('parent');
  expect(summary).not.toHaveProperty('chain');
});

test('with the gate on a chain session on another harness is refused before a worktree', () => {
  const { ctx, worktrees } = context(true);
  // Thrown while resolving, as an unknown Agent name is, before the create starts.
  expect(() =>
    sessionCreateOps.fromParams(ctx, { ...params, harness: 'pi', agent: 'director' }),
  ).toThrow(expect.objectContaining({ code: 'bad_params' }));
  expect(worktrees).toEqual([]);
});

test('with the gate off a listed Agent opens an ordinary session, on any harness', async () => {
  const { ctx, sessions } = context(false);
  const summary = await sessionCreateOps.fromParams(ctx, { ...params, agent: 'director' });
  expect(summary).not.toHaveProperty('chain');
  expect(sessions.get(summary.session)).not.toHaveProperty('chain');
  const pi = await sessionCreateOps.fromParams(ctx, {
    ...params,
    harness: 'pi',
    agent: 'director',
  });
  expect(pi).not.toHaveProperty('chain');
});

// Both pass the first check before either inserts; the re-check just before the insert refuses the
// second, and its worktree is taken back, with its branch only when the create made it.
test.each([
  { existing: [], deleted: ['feat'] },
  { existing: ['feat'], deleted: [] },
])(
  'two concurrent Director creates make one root and one conflict (branches $existing)',
  async ({ existing, deleted }) => {
    const { ctx, sessions, worktrees, removed, branches } = context(true);
    branches.push(...existing);
    const results = await Promise.allSettled([
      sessionCreateOps.fromParams(ctx, { ...params, agent: 'director' }),
      sessionCreateOps.fromParams(ctx, { ...params, agent: 'director' }),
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
    sessionCreateOps.fromParams(ctx, { ...params, agent: 'director' }),
    sessionCreateOps.fromParams(ctx, { ...params, agent: 'director' }),
  ]);
  expect(results[1]).toMatchObject({ reason: { code: 'conflict' } });
  expect(removed).toEqual([worktrees[1], 'feat']);
});
