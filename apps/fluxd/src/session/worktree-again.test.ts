import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { rounds } from '../../test/rounds.ts';
import { readIn } from '../../test/read-in.ts';
import { worktreeWorld, type WorktreeWorld } from '../../test/worktree-world.ts';
import { NoBranchError } from '../repos/no-branch-error.ts';
import { sessionLog } from './session-log.ts';

const repo = { remote: 'example.invalid/team/web' };
const gone = new NoBranchError('topic', 'The remote');

// A session whose worktree was removed after its first turn, and a new message.
const removed = async (): Promise<WorktreeWorld & { session: string }> => {
  const world = await worktreeWorld([]);
  const { box, asked, made } = world;
  const { session } = box.open('one', { repo, branch: 'topic' });
  await box.until(() => asked.length === 1);
  made('/a/first');
  await box.turns(session, 1);
  const log = sessionLog({ box: BOX, log: box.store, now: () => 1000 }, session);
  box.store.append([log.change({ folder: null, branch: 'topic' })]);
  box.sessions.look();
  await rounds();
  expect(asked).toHaveLength(1);
  box.send(session, 'two', 'steer');
  await box.until(() => asked.length === 2);
  return { ...world, session };
};

test('without its branch at the remote it starts from the default one, and says so', async () => {
  const { box, session, asked, made, failed, starts } = await removed();
  failed(gone);
  await box.until(() => asked.length === 3);
  expect(asked.map(({ branch }) => branch)).toEqual(['topic', 'topic', undefined]);
  made('/a/second');
  await box.turns(session, 2);
  expect(starts.map(({ folder }) => folder)).toEqual(['/a/first', '/a/second']);
  expect(box.bodies('note', session).at(-1)).toEqual({
    text: 'The remote has no branch "topic". It is made.',
  });
  const [[told] = []] = readIn(box, session).slice(1);
  expect(told).toContain('the folder /a/second, on the branch "flux-1"');
  expect(told).toContain('has no branch "topic"');
  expect(box.state(session)).toMatchObject({ folder: '/a/second', branch: 'flux-1' });
});

test('anything else that goes wrong is not made up for by another branch', async () => {
  const { box, session, asked, failed } = await removed();
  failed();
  await box.until(() => box.state(session)?.doing === 'none');
  expect(asked).toHaveLength(2);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'worktree_failed' });
});

test('a session that never had one does not start on another branch than was asked for', async () => {
  const { box, asked, failed } = await worktreeWorld([]);
  const { session } = box.open('one', { repo, branch: 'topic' });
  await box.until(() => asked.length === 1);
  failed(gone);
  await box.until(() => box.state(session)?.doing === 'none');
  expect(asked).toHaveLength(1);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'worktree_failed' });
});

test('a worktree that the agent asked for does not start on another branch either', async () => {
  const { box, session, asked, made, failed } = await removed();
  made('/a/second');
  await box.turns(session, 2);
  const log = sessionLog({ box: BOX, log: box.store, now: () => 1000 }, session);
  box.store.append([log.change({ afterTurn: { worktree: { repo, branch: 'other' } } })]);
  box.sessions.look();
  await box.until(() => asked.length === 3);
  expect(asked[2]).toMatchObject({ branch: 'other' });
  failed(gone);
  await box.until(() => box.state(session)?.why === 'worktree_failed');
  expect(asked).toHaveLength(3);
});
