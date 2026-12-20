import { expect, test } from 'vitest';

import { createEventLog } from '../create-event-log.ts';
import { createSessionStore } from '../create-session-store.ts';
import type { HandlerContext } from '../handler-context.ts';
import { openDatabase } from '../open-database.ts';
import { sessionLifecycle } from '../session-lifecycle.ts';
import { treeIndex } from './tree-index.ts';

// Unarchiving back into the manager tree (ADR 0042 § 15), through the real unarchive: `fm` is the
// field marshal, `old` an archived one, and `full` a general with 8 live children. Every row's
// worktree is this directory, so the unarchive finds it on disk.

const row = {
  title: 't',
  repo: '/r',
  branch: 'b',
  base: 'HEAD',
  harness: 'claude' as const,
  worktree: import.meta.dirname,
};
const chain = { manager: true, chain: true };

const setup = (chainGate: boolean) => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const add = (session: string, extra: object = {}, archived = false): void => {
    sessions.create({ ...row, session, ...extra });
    sessions.setArchived(session, archived);
  };
  add('fm', chain);
  add('old', chain, true);
  add('full', { ...chain, parent: 'fm' });
  for (const i of [0, 1, 2, 3, 4, 5, 6, 7]) add(`k${String(i)}`, { parent: 'full' });
  const ctx = { chainGate, sessions } as unknown as HandlerContext;
  const unarchive = async (session: string) => {
    await sessionLifecycle.unarchive(ctx, session);
    return sessions.get(session);
  };
  return { add, sessions, unarchive };
};

test('a second root comes back as a non-chain session', async () => {
  const { add, unarchive } = setup(true);
  add('fm2', chain, true);
  const back = await unarchive('fm2');
  expect(back.archived).toBe(false);
  expect(back).not.toHaveProperty('chain');
});

test('a root comes back as the field marshal when there is no other', async () => {
  const { sessions, unarchive } = setup(true);
  sessions.setArchived('fm', true);
  await expect(unarchive('fm')).resolves.toMatchObject({ chain: true });
});

test('a child of an archived or missing parent goes to Unassigned, non-chain if a root exists', async () => {
  const { add, unarchive } = setup(true);
  add('gen', { ...chain, parent: 'old' }, true);
  const back = await unarchive('gen');
  expect(back).not.toHaveProperty('parent');
  expect(back).not.toHaveProperty('chain');
  add('lost', { parent: 'ghost' }, true);
  await expect(unarchive('lost')).resolves.not.toHaveProperty('parent');
});

test('a child whose parent has no room or wrong tier goes to Unassigned; one that fits keeps it', async () => {
  const { add, unarchive } = setup(true);
  add('k8', { parent: 'full' }, true);
  add('cap', { parent: 'fm' }, true);
  add('lead', { ...chain, parent: 'fm' }, true);
  await expect(unarchive('k8')).resolves.not.toHaveProperty('parent');
  await expect(unarchive('lead')).resolves.toMatchObject({ parent: 'fm', chain: true });
  // A v1.8.0 Builder straight under the Director is a placement the tiers refuse (ADR 0063 § 1).
  await expect(unarchive('cap')).resolves.not.toHaveProperty('parent');
});

test('a second root back as non-chain sends its live children to Unassigned, generals non-chain', async () => {
  const { add, sessions, unarchive } = setup(true);
  add('orph', { ...chain, parent: 'old' });
  add('cap', { parent: 'old' }, true);
  add('kid', { parent: 'old' });
  await expect(unarchive('old')).resolves.not.toHaveProperty('chain');
  // The general goes to Unassigned non-chain, so `fm` stays the one root; the captain just moves.
  const orph = sessions.get('orph');
  expect(orph).not.toHaveProperty('parent');
  expect(orph).not.toHaveProperty('chain');
  expect(sessions.get('kid')).not.toHaveProperty('parent');
  expect(treeIndex(sessions).roots()).toHaveLength(1);
  // `old` is live again but not `chain`, so a captain of it comes back Unassigned.
  await expect(unarchive('cap')).resolves.not.toHaveProperty('parent');
});

test('a general stripped of chain takes its own captains to Unassigned too', async () => {
  const { add, sessions, unarchive } = setup(true);
  add('g1', { ...chain, parent: 'old' });
  add('k', { parent: 'g1' });
  await unarchive('old');
  expect(treeIndex(sessions).roots()).toHaveLength(1);
  const g1 = sessions.get('g1');
  expect(g1).not.toHaveProperty('parent');
  expect(g1).not.toHaveProperty('chain');
  expect(sessions.get('k')).not.toHaveProperty('parent');
});

test('a general back in Unassigned is non-chain even with no live root', async () => {
  const { add, sessions, unarchive } = setup(true);
  sessions.setArchived('fm', true);
  add('gen', { ...chain, parent: 'old' }, true);
  const back = await unarchive('gen');
  expect(back).not.toHaveProperty('parent');
  expect(back).not.toHaveProperty('chain');
});

test('with the gate off an unarchive leaves the tree columns alone', async () => {
  const { add, unarchive } = setup(false);
  add('fm2', chain, true);
  add('k8', { parent: 'full' }, true);
  await expect(unarchive('fm2')).resolves.toMatchObject({ chain: true });
  await expect(unarchive('k8')).resolves.toMatchObject({ parent: 'full' });
});
