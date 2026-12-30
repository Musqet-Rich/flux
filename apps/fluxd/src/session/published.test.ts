import type { PullRequest } from '@flux/protocol';
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { ended, type HandAgent, handAgent } from '../../test/hand-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import type { AgentEvent } from '../agent/agent.ts';
import { sessionLog } from './session-log.ts';

const address = 'https://github.com/team/web/pull/12';
const id = 'github.com/team/web#12';
const published = (at = address): AgentEvent => ({ kind: 'published', address: at });
const again: AgentEvent = { kind: 'published', address, again: true };

interface Working {
  readonly box: RunningBox;
  readonly session: string;
  readonly first: string;
  readonly hand: HandAgent;
}

// Its first turn runs.
const working = async (): Promise<Working> => {
  const hand = handAgent();
  const box = await runningBox(hand.agent);
  const { session, id: first } = box.open('one');
  await hand.gave(1);
  hand.tell({ kind: 'turn-opened', by: 'message' });
  return { box, session, first, hand };
};

test('a pull request that the agent published belongs to the session', async () => {
  const { box, session, first, hand } = await working();
  hand.tell(published());
  const open = { id, state: 'open', waits: false };
  expect(box.state(session)).toMatchObject({ run: 'working', pullRequests: [open] });
  hand.tell(published('https://github.com/team/web/pull/13'), ended([first]));
  const all = [open, { ...open, id: 'github.com/team/web#13' }];
  expect(box.state(session)).toMatchObject({ run: 'finished', pullRequests: all });
});

test('one that it has already, and what is no pull request, writes nothing', async () => {
  const { box, session, hand } = await working();
  hand.tell(published());
  const before = box.written(session).length;
  hand.tell(published(), published('https://github.com/Team/Web/pull/12'));
  hand.tell(published('https://example.com/team/web/pull/12'), published('odd'));
  expect(box.written(session)).toHaveLength(before);
});

test('only a closed one of its own is opened again', async () => {
  const { box, session, hand } = await working();
  hand.tell(again);
  expect(box.state(session)?.pullRequests).toBeNull();
  const log = sessionLog({ box: BOX, log: box.store, now: () => 1000 }, session);
  const was = { id, waits: true, title: 'Fix the clock' };
  box.store.append([log.change({ pullRequests: [{ ...was, state: 'closed' }] })]);
  hand.tell(again);
  expect(box.state(session)?.pullRequests).toEqual([{ ...was, state: 'open' }]);
  box.store.append([log.change({ pullRequests: [{ ...was, state: 'merged' }] })]);
  hand.tell(again);
  expect(box.state(session)?.pullRequests).toEqual([{ ...was, state: 'merged' }]);
});

test('a session keeps the latest 50', async () => {
  const { box, session, hand } = await working();
  const all = Array.from({ length: 52 }, (_, at) => published(`${address}${String(at)}`));
  hand.tell(...all);
  const kept = box.state(session)?.pullRequests?.map((one) => one.id);
  expect(kept).toHaveLength(50);
  expect([kept?.[0], kept?.[49]]).toEqual([`${id}2`, `${id}51`]);
});

test('over 50, those that are not open any more go first', async () => {
  const { box, session, hand } = await working();
  const log = sessionLog({ box: BOX, log: box.store, now: () => 1000 }, session);
  const all = Array.from({ length: 50 }, (_, at): PullRequest => ({
    id: `${id}${String(at)}`,
    state: 'open',
    waits: false,
  }));
  const merged: PullRequest = { id: `${id}7`, state: 'merged', waits: false };
  box.store.append([log.change({ pullRequests: all.with(7, merged) })]);
  hand.tell(published(`${address}50`), published(`${address}51`));
  const kept = box.state(session)?.pullRequests?.map((one) => one.id);
  expect(kept).toHaveLength(50);
  expect(kept).not.toContain(`${id}7`);
  expect([kept?.[0], kept?.[49]]).toEqual([`${id}1`, `${id}51`]);
});
