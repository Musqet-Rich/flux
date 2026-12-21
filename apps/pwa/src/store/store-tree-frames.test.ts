import type { SessionSummary } from '@flux/protocol';
import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';

// The tree rows' data (ADR 0042 § 17): `hello.attention` says the box computes the chips, and the
// live `session.attention` and `session.parent` frames move the stored summaries, each restating
// its whole set of fields, so an absent one clears what was there.

const summary = (session: string, extra: Partial<SessionSummary> = {}): SessionSummary => ({
  session,
  title: session,
  repo: '/repos/r',
  branch: 'flux/one',
  harness: 'claude',
  state: 'idle',
  lastSeq: 0,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  ...extra,
});

const setup = async (hello: {
  sessions: SessionSummary[];
  attention?: boolean;
  hierarchy?: boolean;
}) => {
  const box = await pairedStore([], {
    hello: () => ({ protocol: 1, daemon: 'box', ...hello }),
  });
  await until(() => box.store.state.sessions.length === hello.sessions.length);
  return box;
};

const find = (sessions: readonly SessionSummary[], id: string): SessionSummary | undefined =>
  sessions.find((s) => s.session === id);

test('a box that computes attention says so in its hello', async () => {
  const { store } = await setup({ sessions: [summary('s1')], attention: true });
  await until(() => store.state.attentionCapable);
  expect(store.state.attentionCapable).toBe(true);
  store.stop();
});

test('a box from before attention leaves the tree on the session state', async () => {
  const { store } = await setup({ sessions: [summary('s1')] });
  expect(store.state.attentionCapable).toBe(false);
  store.stop();
});

// The tree calls follow `hello.hierarchy` alone: `attention` without it offers none.
test.each([
  [{ attention: true }, false],
  [{ attention: true, hierarchy: true }, true],
])('a hello with %j takes the tree calls: %s', async (flags, expected) => {
  const { store } = await setup({ sessions: [summary('s1')], ...flags });
  await until(() => store.state.attentionCapable);
  expect(store.state.hierarchy).toBe(expected);
  store.stop();
});

test('session.attention sets the chip, status line and unread seq, and clears what it omits', async () => {
  const { store, relay } = await setup({ sessions: [summary('s1')], attention: true });
  await relay.ephemeral({
    type: 'session.attention',
    session: 's1',
    attention: 'needs_you',
    lastStatus: 'blocked on review',
    unreadSeq: 7,
    prWait: 268,
  });
  await until(() => store.state.sessions[0]?.attention === 'needs_you');
  expect(store.state.sessions[0]).toMatchObject({
    lastStatus: 'blocked on review',
    unreadSeq: 7,
    prWait: 268,
  });
  await relay.ephemeral({ type: 'session.attention', session: 's1', attention: 'running' });
  await until(() => store.state.sessions[0]?.attention === 'running');
  expect(store.state.sessions[0]?.lastStatus).toBeUndefined();
  expect(store.state.sessions[0]?.unreadSeq).toBeUndefined();
  expect(store.state.sessions[0]?.prWait).toBeUndefined();
  store.stop();
});

test('session.parent restates the whole tree position', async () => {
  const sessions = [summary('m', { chain: true }), summary('c', { down: true })];
  const { store, relay } = await setup({ sessions, attention: true });
  await relay.ephemeral({ type: 'session.parent', session: 'c', parent: 'm', chain: true });
  await until(() => find(store.state.sessions, 'c')?.parent === 'm');
  expect(find(store.state.sessions, 'c')).toMatchObject({ chain: true });
  expect(find(store.state.sessions, 'c')?.down).toBeUndefined();
  await relay.ephemeral({ type: 'session.parent', session: 'c', wasUnder: 'm' });
  await until(() => find(store.state.sessions, 'c')?.parent === undefined);
  expect(find(store.state.sessions, 'c')?.chain).toBeUndefined();
  expect(find(store.state.sessions, 'c')?.wasUnder).toBe('m');
  await relay.ephemeral({ type: 'session.parent', session: 'c', parent: 'm' });
  await until(() => find(store.state.sessions, 'c')?.parent === 'm');
  expect(find(store.state.sessions, 'c')?.wasUnder).toBeUndefined();
  expect(find(store.state.sessions, 'm')).toMatchObject({ chain: true });
  store.stop();
});

// ADR 0063 § 1: the tier follows the place, so a move restates it, and a move out of the tree
// (Unassigned, no tier) clears it.
test('session.parent moves the tier with the session', async () => {
  const sessions = [
    summary('d', { chain: true, tier: 'director' }),
    summary('c', { tier: 'builder' }),
  ];
  const { store, relay } = await setup({ sessions, attention: true });
  await relay.ephemeral({
    type: 'session.parent',
    session: 'c',
    parent: 'd',
    chain: true,
    tier: 'lead',
  });
  await until(() => find(store.state.sessions, 'c')?.tier === 'lead');
  expect(find(store.state.sessions, 'c')).toMatchObject({ parent: 'd', chain: true });
  await relay.ephemeral({ type: 'session.parent', session: 'c', wasUnder: 'd' });
  await until(() => find(store.state.sessions, 'c')?.parent === undefined);
  expect(find(store.state.sessions, 'c')?.tier).toBeUndefined();
  expect(find(store.state.sessions, 'd')?.tier).toBe('director');
  store.stop();
});

// ADR 0063 § 13: a manager's archive or revive moves the row without a refetch.
test('session.parent carries the archived flag, and clears it on a revive', async () => {
  const { store, relay } = await setup({
    sessions: [summary('c', { parent: 'm' })],
    attention: true,
  });
  await relay.ephemeral({ type: 'session.parent', session: 'c', parent: 'm', archived: true });
  await until(() => find(store.state.sessions, 'c')?.archived === true);
  await relay.ephemeral({ type: 'session.parent', session: 'c', parent: 'm' });
  await until(() => find(store.state.sessions, 'c')?.archived === undefined);
  expect(find(store.state.sessions, 'c')?.parent).toBe('m');
  store.stop();
});

test('a tree frame for a session not in the list is dropped', async () => {
  const { store, relay } = await setup({ sessions: [summary('s1')], attention: true });
  await relay.ephemeral({ type: 'session.parent', session: 'zz', parent: 's1' });
  await relay.ephemeral({ type: 'session.attention', session: 'zz', attention: 'held' });
  await relay.ephemeral({ type: 'session.attention', session: 's1', attention: 'held' });
  await until(() => store.state.sessions[0]?.attention === 'held');
  expect(store.state.sessions.map((s) => s.session)).toEqual(['s1']);
  store.stop();
});
