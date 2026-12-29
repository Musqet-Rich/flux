import { expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { ended, handAgent, type HandAgent } from '../../test/hand-agent.ts';
import { say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import type { AgentEvent } from '../agent/agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const work = '00000000-0000-4000-8000-000000000001';
const opened: AgentEvent = { kind: 'turn-opened', by: 'message' };
const byItself: AgentEvent = { kind: 'turn-opened', by: 'agent' };

interface World extends HandAgent {
  readonly box: RunningBox;
  readonly session: string;
  readonly id: string;
  readonly ids: () => string[];
}

// Its first message is read, and its turn runs.
const world = async (): Promise<World> => {
  const hand = handAgent();
  const box = await runningBox(hand.agent);
  const { session, id } = box.open('hello');
  await hand.gave(1);
  hand.tell(opened, { kind: 'message', id, state: 'read' });
  return { ...hand, box, session, id, ids: () => hand.given.map((one) => one.id) };
};

const statusOf = (box: RunningBox, session: string, message: string): unknown =>
  box.bodies('queue', session).findLast(({ id }) => id === message)?.status;

test('a steer is read in the turn that runs, once its tool ends, and the log says so', async () => {
  const tool = Promise.withResolvers<void>();
  const script = byText({
    hello: [{ do: 'tool', tool: 'Bash', output: '', until: tool.promise }, say('Done.')],
    steer: [say('That too.')],
  });
  const box = await runningBox(scriptedAgent(script));
  const { session, id } = box.open('hello');
  await box.until(() => box.live.some(({ topic }) => topic === 'tool'));
  const steer = box.send(session, 'steer', 'steer');
  const later = box.send(session, 'later');
  // The agent has it at once, though it has not read it.
  expect(statusOf(box, session, steer)).toBe('given');
  expect(box.queue(session)).toMatchObject([{ id: later, status: 'waiting' }]);
  tool.resolve();
  await box.turns(session, 2);
  const [first, second] = box.bodies('turn.ended', session);
  expect(first?.read).toEqual([id, steer]);
  expect(second?.read).toEqual([later]);
  expect(box.bodies('msg.user', session)).toMatchObject([
    { id, turn: first?.turn },
    { id: steer, turn: first?.turn },
    { id: later, turn: second?.turn },
  ]);
  expect(box.bodies('msg.agent', session).map(({ text }) => text)).toEqual(['Done.', 'That too.']);
});

test('steers are given in the order they came, before all that is queued', async () => {
  const { box, session, id, ids, tell, gave } = await world();
  const queued = box.send(session, 'queued');
  const one = box.send(session, 'one', 'steer');
  const two = box.send(session, 'two', 'steer');
  expect(ids()).toEqual([id, one, two]);
  box.sessions.look();
  tell(ended([id, one, two]));
  await gave(4);
  expect(ids()).toEqual([id, one, two, queued]);
});

test('one that came too late for its turn is read in the next, and nothing gets before it', async () => {
  const { box, session, id, ids, tell, gave } = await world();
  const late = box.send(session, 'late', 'steer');
  const queued = box.send(session, 'queued');
  tell(ended([id]));
  const between = box.send(session, 'between', 'steer');
  expect(box.state(session)?.doing).toBe('none');
  expect(ids()).toEqual([id, late]);
  tell(opened);
  // It is a turn like any other, so it takes a steer.
  expect(ids()).toEqual([id, late, between]);
  tell(ended([late, between]));
  await gave(4);
  expect(ids()).toEqual([id, late, between, queued]);
  expect(box.bodies('turn.ended', session).map(({ read }) => read)).toEqual([
    [id],
    [late, between],
  ]);
});

test('one that was read without a word until its turn was over holds up nothing', async () => {
  const { box, session, id, ids, tell, gave } = await world();
  const steer = box.send(session, 'steer', 'steer');
  const queued = box.send(session, 'queued');
  tell(ended([id]), { kind: 'message', id: steer, state: 'read' });
  await gave(3);
  expect(ids()).toEqual([id, steer, queued]);
  expect(box.bodies('turn.ended', session).map(({ read }) => read)).toEqual([[id], [steer]]);
});

test('a steer goes into a turn that the agent opened by itself, and starts one if none runs', async () => {
  const { box, session, id, ids, tell, gave } = await world();
  tell({ kind: 'background', work: [{ id: work, description: 'Tests' }] }, ended([id]));
  const starts = box.send(session, 'starts one', 'steer');
  await gave(2);
  expect(box.state(session)?.background).toHaveLength(1);
  tell(opened, ended([starts]), byItself);
  const own = box.state(session)?.turn;
  const steer = box.send(session, 'steer', 'steer');
  expect(ids()).toEqual([id, starts, steer]);
  expect(own?.openedBy).toBe('agent');
  expect(box.bodies('msg.user', session)[2]?.turn).toBe(own?.id);
});
