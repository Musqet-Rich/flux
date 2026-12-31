import type { SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { drafts } from '../../test/drafts.ts';
import { settledWorld } from '../../test/settled-world.ts';
import { sessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import { BOX } from '../../test/box-log.ts';
import { isToEnd } from './is-to-end.ts';

const idle = { hasAgent: true, isResting: () => true };

// A session that is settled, and at rest otherwise.
const world = async (more: Partial<SessionState> = {}) => {
  const { box, session, place } = await settledWorld('plain');
  await box.sessions.close();
  const parts = { box: BOX, log: box.store, now: () => 1000 } as unknown as SessionParts;
  box.store.append([sessionLog(parts, session).change(more)]);
  place('settled');
  return { box, asks: (runner = idle) => isToEnd(parts, session, runner), session };
};

test('it is, if an agent is here and at rest', async () => {
  const { asks } = await world();
  expect(asks()).toBe(true);
  expect(asks({ ...idle, hasAgent: false })).toBe(false);
  expect(asks({ ...idle, isResting: () => false })).toBe(false);
});

test.each([
  { doing: 'move' },
  { doing: 'worktree' },
  { run: 'waiting_for_account', why: 'no_account' },
] as const)('not while it is at something: %j', async (state) => {
  const { asks } = await world(state);
  expect(asks()).toBe(false);
});

test.each([
  { state: {}, is: false },
  { state: { run: 'needs_you', why: 'service' }, is: false },
  // It cannot go before a person makes room.
  { state: { run: 'needs_you', why: 'context_full' }, is: true },
] as const)('with a message that waits: %j', async ({ state, is }) => {
  const { box, asks, session } = await world(state);
  box.store.append([drafts.queued(session, 'later')]);
  expect(asks()).toBe(is);
  expect(box.queue(session)).toMatchObject([{ id: 'later', status: 'waiting' }]);
});

test('not by a box that does not have the session any more', async () => {
  const { box, session, asks } = await world();
  const { log } = box.store;
  const position = { log, seq: box.store.last(log) };
  const body = { box: 'other-box'.padEnd(22, '_'), how: 'taken', position };
  box.store.append([{ kind: 'session.owner', session, term: 2, body }]);
  expect(asks()).toBe(false);
});
