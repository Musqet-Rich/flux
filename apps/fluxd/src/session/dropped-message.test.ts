import { stat } from 'node:fs/promises';
import { expect, test } from 'vitest';

import { bell } from '../../test/bell.ts';
import { ended, handAgent } from '../../test/hand-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import { watchedAgent } from '../../test/watched-agent.ts';
import type { AgentMessage, AgentSession } from '../agent/agent.ts';

type Answer = ReturnType<AgentSession['send']>;

const work = '00000000-0000-4000-8000-000000000001';

test('a message the running process dropped is given to a new one', async () => {
  const answers: Answer[] = ['given', 'resume-first', 'given'];
  const given: string[] = [];
  const { ring, until } = bell();
  const send = ({ id }: AgentMessage): Answer => {
    ring();
    return answers[given.push(id) - 1] as Answer;
  };
  const hand = handAgent({ send });
  const { watched, starts } = watchedAgent(hand.agent);
  const box = await runningBox(watched);
  const { session, id } = box.open('hello');
  await until(() => given.length === 1);
  hand.tell(
    { kind: 'turn-opened', by: 'message' },
    { kind: 'background', work: [{ id: work, description: 'Tests' }] },
    ended([id]),
  );
  const second = box.send(session, 'second');
  await until(() => given.length === 3);
  expect(given).toEqual([id, second, second]);
  expect(starts).toHaveLength(2);
  expect(box.state(session)).toMatchObject({ doing: 'turn', background: null });
  expect(box.bodies('note', session)[0]?.text).toContain('Tests');
});

test('a message dropped after somebody wrote goes first, and nothing is held', async () => {
  const stopped = Promise.withResolvers<void>();
  const hand = handAgent({ stop: () => stopped.promise });
  const box = await runningBox(hand.agent);
  const { session, id } = box.open('hello');
  await hand.gave(1);
  const turn = await box.running(session);
  box.command('session.stop', { turn }, { to: session });
  const more = box.send(session, 'more');
  hand.tell(
    { kind: 'turn-opened', by: 'message' },
    { kind: 'message', id, state: 'dropped' },
    { kind: 'turn-ended', how: 'stopped', answered: [], usage: [] },
  );
  await hand.gave(2);
  // Only now does it say that it stopped, and that is not about the turn that runs by now.
  stopped.resolve();
  await stat('.');
  expect(box.bodies('turn.ended', session)).toHaveLength(1);
  hand.tell({ kind: 'turn-opened', by: 'message' }, ended([id]));
  await hand.gave(3);
  expect(hand.given.map((one) => one.id)).toEqual([id, id, more]);
});
