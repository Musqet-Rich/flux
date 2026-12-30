import { beforeEach, expect, test } from 'vitest';

import { waits } from '../../test/paying-box.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { type WatchedAgent, watchedAgent } from '../../test/watched-agent.ts';
import type { Agent } from '../agent/agent.ts';
import { AgentUnusableError } from '../agent/agent-unusable-error.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const reason = 'It is too old.';

let isGood: boolean;
let agent: WatchedAgent;
let box: RunningBox;
const signIn: Agent['signIn'] = (place) =>
  isGood ? agent.watched.signIn(place) : Promise.reject(new AgentUnusableError(reason));

beforeEach(async () => {
  isGood = false;
  agent = watchedAgent(scriptedAgent(() => []));
  box = await runningBox({ ...agent.watched, signIn });
});

test('one that does not do what Flux needs is not started, and its session waits', async () => {
  const { session } = box.open('hello');
  await waits(box, session, 'unusable_agent');
  expect(box.state(session)?.run).toBe('needs_you');
  // The box says what is wrong with it, for as long as that is so.
  expect(box.bodies('note', session)).toEqual([]);
  expect(agent.starts).toEqual([]);
  isGood = true;
  box.command('session.continue', {}, { to: session });
  await box.turns(session, 1);
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null });
});

test('one that comes to be so while its process runs gets no more turns', async () => {
  isGood = true;
  const { session } = box.open('one');
  await box.turns(session, 1);
  isGood = false;
  box.send(session, 'two');
  await waits(box, session, 'unusable_agent');
  expect(box.bodies('turn.ended', session)).toHaveLength(1);
});

test('nothing waits for it any more once the only message is removed', async () => {
  const { session, id } = box.open('one');
  await waits(box, session, 'unusable_agent');
  box.command('queue.remove', { message: id }, { to: session });
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null });
});
