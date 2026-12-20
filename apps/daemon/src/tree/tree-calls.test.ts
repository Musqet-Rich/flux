import type { SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { createAskRegistry } from '../create-ask-registry.ts';
import { createSessionStore } from '../create-session-store.ts';
import type { HandlerContext } from '../handler-context.ts';
import { openDatabase } from '../open-database.ts';
import { openStores } from '../open-stores.ts';
import { setChain } from './set-chain.ts';
import { setParent } from './set-parent.ts';
import { treeIndex } from './tree-index.ts';

// The operator's tree calls (ADR 0042 § 1) on real stores, the supervisor pool stood in for by
// a list of the sessions whose agent was closed. `fm` is the field marshal, `gen` a general under
// it with captain `cap`, `boss` an idle plain manager, and `w` a session nobody manages. Rows are
// created a second apart, so "oldest first" is well defined.

const row = { title: 't', repo: '/r', branch: 'b', base: 'HEAD', worktree: '/w' };
const chain = { manager: true, chain: true };

const setup = (chainGate = true) => {
  const db = openDatabase(':memory:');
  const stores = openStores(db, '/r', '/nonexistent/attachments');
  let tick = 0;
  const now = (): Date => new Date(Date.UTC(2026, 0, 1, 0, 0, (tick += 1)));
  const sessions = createSessionStore({ db, lastSeq: stores.log.lastSeq, now });
  const closed: string[] = [];
  // Set to make closing an agent fail.
  const closeFails = { on: false };
  const add = (session: string, extra: object = {}, harness: 'claude' | 'pi' = 'claude') =>
    sessions.create({ ...row, harness, session, ...extra });
  add('fm', chain);
  add('gen', { ...chain, parent: 'fm' });
  add('cap', { parent: 'gen' });
  add('boss', { manager: true });
  add('w');
  const ctx = {
    chainGate,
    sessions,
    log: stores.log,
    asks: createAskRegistry(),
    context: stores.context,
    held: stores.held,
    closeSupervisor: (session: string) => {
      closed.push(session);
      return closeFails.on ? Promise.reject(new RangeError('agent stuck')) : Promise.resolve();
    },
  } as unknown as HandlerContext;
  const state = (session: string, value: SessionState): void => {
    sessions.setState(session, value);
  };
  return { ctx, sessions, add, closed, closeFails, state };
};

const tree = (ctx: HandlerContext) => {
  const index = treeIndex(ctx.sessions);
  return (session: string) => ({
    parent: index.get(session)?.parent,
    chain: index.get(session)?.chain === true,
  });
};

test('with the chain gate off both calls refuse and nothing changes', () => {
  const { ctx } = setup(false);
  expect(() => setChain(ctx, { session: 'boss', chain: true })).toThrow(/not switched on/u);
  expect(() => setParent(ctx, { session: 'w', parent: 'fm' })).toThrow(/not switched on/u);
  expect(tree(ctx)('boss')).toEqual({ parent: undefined, chain: false });
});

test('setChain on makes a parentless plain manager the field marshal, adopting what it opened', async () => {
  const { ctx, sessions, add, closed } = setup();
  sessions.setArchived('fm', true);
  for (const i of [0, 1, 2, 3, 4, 5, 6, 7, 8]) add(`o${String(i)}`, { opener: 'boss' });
  add('gone', { opener: 'boss' });
  sessions.setArchived('gone', true);
  add('other', { opener: 'gen' });
  const change = await setChain(ctx, { session: 'boss', chain: true });
  // The Director takes Leads only (ADR 0063 § 1), so none of what it opened fits: all are named.
  expect(change.adopted).toEqual([]);
  expect(change.unassigned).toEqual(['o0', 'o1', 'o2', 'o3', 'o4', 'o5', 'o6', 'o7', 'o8']);
  const at = tree(ctx);
  expect(at('boss')).toEqual({ parent: undefined, chain: true });
  expect([at('o8').parent, at('gone').parent, at('other').parent]).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
  expect(closed).toEqual(['boss']);
});

test('setChain on refuses a second root, a non-manager, another harness and a busy manager', () => {
  const { ctx, add, state } = setup();
  expect(() => setChain(ctx, { session: 'boss', chain: true })).toThrow(
    /already the field marshal/u,
  );
  expect(() => setChain(ctx, { session: 'w', chain: true })).toThrow(/not a manager/u);
  add('piboss', { manager: true }, 'pi');
  expect(() => setChain(ctx, { session: 'piboss', chain: true })).toThrow(/must run on claude/u);
  state('boss', 'running');
  expect(() => setParent(ctx, { session: 'boss', parent: 'fm' })).toThrow(/running/u);
  expect(tree(ctx)('boss').chain).toBe(false);
});

test('setChain off unassigns the subtree, generals losing chain, and closes each changed agent', async () => {
  const { ctx, add, closed } = setup();
  add('cap2', { parent: 'fm' });
  const change = await setChain(ctx, { session: 'fm', chain: false });
  expect(change.adopted).toEqual([]);
  expect(change.unassigned.toSorted()).toEqual(['cap', 'cap2', 'gen']);
  const at = tree(ctx);
  expect([at('fm'), at('gen'), at('cap')]).toEqual([
    { parent: undefined, chain: false },
    { parent: undefined, chain: false },
    { parent: undefined, chain: false },
  ]);
  expect(closed.toSorted()).toEqual(['fm', 'gen']);
  expect(treeIndex(ctx.sessions).roots()).toEqual([]);
});

test('setChain off on a general takes it to Unassigned; a busy general below refuses it all', async () => {
  const { ctx, state } = setup();
  state('gen', 'waiting_user');
  expect(() => setChain(ctx, { session: 'fm', chain: false })).toThrow(/waiting on an ask/u);
  expect(tree(ctx)('fm').chain).toBe(true);
  state('gen', 'idle');
  await expect(setChain(ctx, { session: 'gen', chain: false })).resolves.toEqual({
    adopted: [],
    unassigned: ['cap'],
  });
  expect(tree(ctx)('gen')).toEqual({ parent: undefined, chain: false });
  await expect(setChain(ctx, { session: 'gen', chain: false })).resolves.toEqual({
    adopted: [],
    unassigned: [],
  });
});

test('setParent moves a session under a live chain manager, by the tree rules', async () => {
  const { ctx, closed } = setup();
  await setParent(ctx, { session: 'w', parent: 'gen' });
  expect(tree(ctx)('w').parent).toBe('gen');
  expect(closed).toEqual([]);
  expect(() => setParent(ctx, { session: 'w', parent: 'cap' })).toThrow(
    /not a live chain manager/u,
  );
  expect(() => setParent(ctx, { session: 'fm', parent: 'gen' })).toThrow(/a cycle/u);
  expect(() => setParent(ctx, { session: 'gen', parent: 'gen' })).toThrow(/a cycle/u);
});

test('setParent on a plain manager makes it a general, adopting what it opened', async () => {
  const { ctx, add, closed } = setup();
  add('o', { opener: 'boss' });
  const change = await setParent(ctx, { session: 'boss', parent: 'fm' });
  expect(change).toEqual({ adopted: ['o'], unassigned: [] });
  const at = tree(ctx);
  expect([at('boss'), at('o').parent]).toEqual([{ parent: 'fm', chain: true }, 'boss']);
  expect(closed).toEqual(['boss']);
  // A Lead sits only under the Director (ADR 0063 § 1).
  add('boss2', { manager: true });
  expect(() => setParent(ctx, { session: 'boss2', parent: 'gen' })).toThrow(/opens Builders only/u);
});

test('setParent null unassigns a session, but never detaches a general', async () => {
  const { ctx, sessions } = setup();
  await setParent(ctx, { session: 'cap', parent: null });
  expect(tree(ctx)('cap').parent).toBeUndefined();
  expect(() => setParent(ctx, { session: 'gen', parent: null })).toThrow(/cannot be detached/u);
  sessions.setArchived('w', true);
  expect(() => setParent(ctx, { session: 'w', parent: 'fm' })).toThrow(/archived/u);
});

test('a failed close after the change is saved still answers with what moved', async () => {
  const { ctx, add, closeFails } = setup();
  add('o', { opener: 'boss' });
  closeFails.on = true;
  await expect(setParent(ctx, { session: 'boss', parent: 'fm' })).resolves.toEqual({
    adopted: ['o'],
    unassigned: [],
  });
  await expect(setChain(ctx, { session: 'gen', chain: false })).resolves.toEqual({
    adopted: [],
    unassigned: ['cap'],
  });
});

test('an orphaned general is re-parented under a new field marshal', async () => {
  const { ctx, sessions } = setup();
  sessions.setArchived('fm', true);
  await setChain(ctx, { session: 'boss', chain: true });
  await setParent(ctx, { session: 'gen', parent: 'boss' });
  expect(tree(ctx)('gen')).toEqual({ parent: 'boss', chain: true });
  expect(tree(ctx)('cap').parent).toBe('gen');
});

test('the field marshal is never moved under an orphaned general', () => {
  const { ctx, add } = setup();
  add('old', chain);
  add('orph', { ...chain, parent: 'old' });
  ctx.sessions.setArchived('old', true);
  expect(() => setParent(ctx, { session: 'fm', parent: 'orph' })).toThrow(/opens Builders only/u);
  expect(tree(ctx)('fm')).toEqual({ parent: undefined, chain: true });
});

test('setParent obeys the tiers and counts a full Lead, but never the session against itself', async () => {
  const { ctx, add } = setup();
  // A Builder never goes straight under the Director (ADR 0063 § 1).
  expect(() => setParent(ctx, { session: 'w', parent: 'fm' })).toThrow(/opens Leads only/u);
  for (const i of [1, 2, 3, 4, 5, 6, 7]) add(`k${String(i)}`, { parent: 'gen' });
  expect(() => setParent(ctx, { session: 'w', parent: 'gen' })).toThrow(/8 live Builders/u);
  await expect(setParent(ctx, { session: 'k1', parent: 'gen' })).resolves.toEqual({
    adopted: [],
    unassigned: [],
  });
  expect(tree(ctx)('w').parent).toBeUndefined();
});

test('setParent null on the field marshal changes nothing', async () => {
  const { ctx } = setup();
  await expect(setParent(ctx, { session: 'fm', parent: null })).resolves.toEqual({
    adopted: [],
    unassigned: [],
  });
  expect(
    treeIndex(ctx.sessions)
      .roots()
      .map((s) => s.session),
  ).toEqual(['fm']);
});
