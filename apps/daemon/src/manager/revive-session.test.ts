import { expect, test } from 'vitest';

import { createEventLog } from '../create-event-log.ts';
import { createSessionStore } from '../create-session-store.ts';
import type { HandlerContext } from '../handler-context.ts';
import { openDatabase } from '../open-database.ts';
import { reviveSession } from './revive-session.ts';

// A revive (ADR 0063 § 13.3) through the real unarchive: it counts against the parent's cap of 8
// and is refused at it, leaving the session archived, where the operator's unarchive would send it
// to Unassigned (tree/rejoin-tree.test.ts). Every worktree is this directory, so it is on disk.

const row = {
  title: 't',
  repo: '/r',
  branch: 'b',
  base: 'HEAD',
  harness: 'claude' as const,
  worktree: import.meta.dirname,
};
const chain = { manager: true, chain: true };

const setup = (chainGate = true) => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const add = (session: string, extra: object = {}, archived = false): void => {
    sessions.create({ ...row, session, ...extra });
    sessions.setArchived(session, archived);
  };
  add('dir', chain);
  add('lead', { ...chain, parent: 'dir' });
  for (const i of [0, 1, 2, 3, 4, 5, 6]) add(`k${String(i)}`, { parent: 'lead' });
  add('b1', { parent: 'lead' }, true);
  add('b2', { parent: 'lead' }, true);
  const ctx = { chainGate, sessions } as unknown as HandlerContext;
  return { add, sessions, revive: (session: string) => reviveSession(ctx, session) };
};

test('a revive under a Lead with room unarchives the Builder in its place', async () => {
  const { sessions, revive } = setup();
  await revive('b1');
  expect(sessions.get('b1')).toMatchObject({ archived: false, parent: 'lead' });
});

test('at the cap of 8 a revive is refused and the Builder stays archived', async () => {
  const { sessions, revive } = setup();
  await revive('b1');
  await expect(revive('b2')).rejects.toMatchObject({
    code: 'conflict',
    message: expect.stringMatching(/already has 8 live Builders/u),
  });
  expect(sessions.get('b2')).toMatchObject({ archived: true, parent: 'lead' });
});

test('two revives at once for the last place: one comes back, the other is refused, none Unassigned', async () => {
  const { sessions, revive } = setup();
  const both = await Promise.allSettled([revive('b1'), revive('b2')]);
  expect(both.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
  expect(sessions.get('b1')).toMatchObject({ archived: false, parent: 'lead' });
  expect(sessions.get('b2')).toMatchObject({ archived: true, parent: 'lead' });
});

test('a Builder its tier no longer allows there is refused, not sent to Unassigned', async () => {
  const { add, sessions, revive } = setup();
  // A v1.8.0 Builder straight under the Director (ADR 0063 § 1).
  add('old', { parent: 'dir' }, true);
  await expect(revive('old')).rejects.toThrow(/opens Leads only/u);
  expect(sessions.get('old')).toMatchObject({ archived: true, parent: 'dir' });
});

test('under an archived parent there is no cap to meet: it comes back as the unarchive places it', async () => {
  const { add, sessions, revive } = setup();
  add('gone', { ...chain, parent: 'dir' }, true);
  add('b3', { parent: 'gone' }, true);
  await revive('b3');
  expect(sessions.get('b3').archived).toBe(false);
  expect(sessions.get('b3')).not.toHaveProperty('parent');
});
