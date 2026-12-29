import { expect, test } from 'vitest';

import { ended, type HandAgent, handAgent } from '../../test/hand-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { watchedAgent } from '../../test/watched-agent.ts';
import type { AgentEvent, AgentSession } from '../agent/agent.ts';

const work = [{ id: '00000000-0000-4000-8000-000000000001', description: 'A build' }];
const byMessage: AgentEvent = { kind: 'turn-opened', by: 'message' };
const byAgent: AgentEvent = { kind: 'turn-opened', by: 'agent' };
const left: AgentEvent = { kind: 'background', work };
const over: AgentEvent = { kind: 'background', work: [] };

interface Left {
  readonly box: RunningBox;
  readonly session: string;
  readonly id: string;
  readonly hand: HandAgent;
  readonly ends: () => number;
  readonly pass: (time: number) => void;
}

// Its first turn runs and has left something running, and by now another account is picked.
const leaving = async (): Promise<Left> => {
  let ends = 0;
  let time = 1000;
  const hand = handAgent({
    end: () => {
      ends += 1;
      return Promise.resolve();
    },
  });
  const box = await runningBox(hand.agent, { now: () => time });
  const { session, id } = box.open('one');
  await hand.gave(1);
  hand.tell(byMessage, left);
  signIns.pick(box, 'org/other/subscription');
  const pass = (more: number): void => {
    time += more;
  };
  return { box, session, id, hand, ends: () => ends, pass };
};

test('a look right after the work has ended does not keep the agent from hearing of it', async () => {
  const { box, session, id, hand, ends } = await leaving();
  hand.tell(ended([id]), over);
  box.sessions.look();
  expect(ends()).toBe(0);
  hand.tell(byAgent, { kind: 'text', text: 'It is built.' });
  box.sessions.look();
  expect(ends()).toBe(0);
  hand.tell(ended([]));
  expect(ends()).toBe(1);
  expect(box.bodies('msg.agent', session)).toMatchObject([{ text: 'It is built.' }]);
});

test('if the work ends during a turn, the agent may hear of it in the next', async () => {
  const { id, hand, ends } = await leaving();
  hand.tell(over, ended([id]));
  expect(ends()).toBe(0);
  hand.tell(byAgent, ended([]));
  expect(ends()).toBe(1);
});

test('a turn that was open before the work ended is not the one that tells of it', async () => {
  const { box, id, hand, ends, pass } = await leaving();
  hand.tell(ended([id]), byAgent, over, ended([]));
  expect(ends()).toBe(0);
  pass(9999);
  box.sessions.look();
  expect(ends()).toBe(0);
  pass(1);
  box.sessions.look();
  expect(ends()).toBe(1);
});

test('while some of the work goes on, the agent is kept however often it tells of the rest', async () => {
  const { box, id, hand, ends, pass } = await leaving();
  const second = { id: '00000000-0000-4000-8000-000000000002', description: 'A test' };
  hand.tell({ kind: 'background', work: [...work, second] }, ended([id]), left);
  hand.tell(byAgent, ended([]));
  pass(60_000);
  box.sessions.look();
  expect(ends()).toBe(0);
});

test('work that ends in the turn that tells of other work is told of as well', async () => {
  const { box, session, id, hand, ends } = await leaving();
  const second = { id: '00000000-0000-4000-8000-000000000002', description: 'A test' };
  hand.tell({ kind: 'background', work: [...work, second] }, ended([id]), left);
  hand.tell(byAgent, over, ended([]));
  expect(ends()).toBe(0);
  hand.tell(byAgent, { kind: 'text', text: 'It is built.' }, ended([]));
  expect(ends()).toBe(1);
  expect(box.bodies('msg.agent', session)).toMatchObject([{ text: 'It is built.' }]);
});

test('nor is a turn for a message that came too late for the one before', async () => {
  const { id, hand, ends } = await leaving();
  hand.tell(ended([]), over, byMessage, ended([id]));
  expect(ends()).toBe(0);
  hand.tell(byAgent, ended([]));
  expect(ends()).toBe(1);
});

test('a new process has nothing to hear of, and starts only with the picked account', async () => {
  // It dropped the second one before.
  const answers: string[] = ['given', 'resume-first'];
  const sent: string[] = [];
  const first = Promise.withResolvers<void>();
  const send: AgentSession['send'] = (message) => {
    sent.push(message.id);
    first.resolve();
    return answers.shift() as 'given';
  };
  const hand = handAgent({ send });
  const { watched, starts } = watchedAgent(hand.agent);
  const box = await runningBox(watched);
  const { session, id } = box.open('one');
  await first.promise;
  hand.tell(byMessage, left, ended([id]), over);
  signIns.pick(box, 'org/other/subscription');
  const second = box.send(session, 'two');
  await box.until(() => box.state(session)?.why === 'other_account');
  expect(sent).toEqual([id, second]);
  expect(starts).toHaveLength(1);
});
