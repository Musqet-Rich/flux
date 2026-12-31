// @full-writes
import { expect, test } from 'vitest';

import { aFile } from '../../test/a-file.ts';
import { byText } from '../../test/by-text.ts';
import { ended, handAgent } from '../../test/hand-agent.ts';
import { never, say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import { withHistory } from '../../test/watched-agent.ts';
import type { AgentEvent } from '../agent/agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import type { Script } from '../agent/script.ts';

const WORK = '00000000-0000-4000-8000-000000000001';
const opened: AgentEvent = { kind: 'turn-opened', by: 'message' };
const died: AgentEvent = { kind: 'exited', how: 'died', reason: 'It broke.' };

test('it carries on before a steer that waits for a file', async () => {
  const given: string[] = [];
  const go = Promise.withResolvers<void>();
  const steps = byText({
    hello: [say('I begin.'), { do: 'wait', until: go.promise }, { do: 'crash' }],
  });
  const script: Script = (messages) => {
    given.push(...messages.map(({ text }) => text));
    return steps(messages);
  };
  const box = await runningBox(scriptedAgent(script));
  const { session } = box.open('hello');
  await box.running(session);
  const message = { text: 'second', attachments: [aFile('abc').named] };
  box.command('session.send', { message, mode: 'steer' }, { to: session });
  go.resolve();
  await box.turns(session, 2);
  expect(given).toEqual(['hello', expect.stringContaining('carry on')]);
  expect(box.queue(session)).toMatchObject([{ message, status: 'waiting' }]);
});

test('an agent that died in its work is told once what happened, and to carry on', async () => {
  const given: string[] = [];
  const go = Promise.withResolvers<void>();
  const steps = byText({
    hello: [
      { do: 'background', id: WORK, until: never, reply: [] },
      say('I begin.'),
      { do: 'wait', until: go.promise },
      { do: 'crash' },
    ],
  });
  const script: Script = (messages) => {
    given.push(...messages.map(({ text }) => text));
    return steps(messages);
  };
  const box = await runningBox(scriptedAgent(script));
  const { session, id } = box.open('hello');
  await box.running(session);
  const second = box.send(session, 'second');
  go.resolve();
  await box.turns(session, 3);
  expect(given).toMatchObject(['hello', expect.stringContaining('scripted crash'), 'second']);
  expect(given[1]).toContain(WORK);
  expect(given[1]).toMatch(/may or may not have taken effect.*carry on/u);
  const carryOn = box.bodies('msg.user', session)[1];
  expect(carryOn).toMatchObject({ from: 'flux', text: given[1] });
  expect(box.bodies('turn.ended', session)).toMatchObject([
    { how: 'cut', read: [id] },
    { how: 'finished', read: [carryOn?.id] },
    { how: 'finished', read: [second] },
  ]);
  const states = box.bodies('session.state', session);
  expect(states.map(({ run }) => run)).not.toContain('needs_you');
  expect(new Set(states.map(({ turn }) => turn?.openedBy))).toContain('carry_on');
});

test('a "carry on" that is cut as well is for the person to look at', async () => {
  let deaths = 0;
  const agent = scriptedAgent(() => {
    deaths += 1;
    return [say('I begin.'), { do: 'crash' }];
  });
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  const second = box.send(session, 'second');
  await box.turns(session, 2);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'cut' });
  expect(box.queue(session)).toMatchObject([{ id: second, status: 'held' }]);
  await box.sessions.close();
  expect(deaths).toBe(2);
});

test('one that was not even read is tried once more, like any message', async () => {
  const lives: Script[] = [
    () => [say('I begin.'), { do: 'crash' }],
    () => [{ do: 'crash', unsaved: true }],
    () => [],
  ];
  const box = await runningBox(scriptedAgent((messages) => lives.shift()?.(messages) as []));
  const { session } = box.open('hello');
  await box.turns(session, 3);
  const [, first, again] = box.bodies('msg.user', session);
  expect(first).toMatchObject({ id: again?.id, from: 'flux', text: again?.text });
  expect(box.bodies('turn.ended', session).map(({ how }) => how)).toEqual([
    'cut',
    'cut',
    'finished',
  ]);
});

test('with a message that may not have been read, the person is asked and not the agent', async () => {
  const hand = handAgent();
  const doubtful = { read: new Set<string>(), doubtful: true };
  const box = await runningBox(withHistory(hand.agent, () => Promise.resolve(doubtful)));
  const { session, id } = box.open('hello');
  await hand.gave(1);
  hand.tell(opened, died);
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ unsure: [id] }]);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'cut' });
  await box.sessions.close();
  expect(hand.given).toHaveLength(1);
});

test('told to go on by the person, it does not hear that its work has ended while that runs', async () => {
  const hand = handAgent();
  const box = await runningBox(hand.agent);
  const { session, id } = box.open('hello');
  await hand.gave(1);
  const work = [{ id: WORK, description: 'A server' }];
  hand.tell(opened, { kind: 'background', work }, ended([id]));
  box.command('session.continue', {}, { to: session });
  await hand.gave(2);
  expect(hand.given[1]?.text).toContain('The operator wants you to go on.');
  expect(hand.given[1]?.text).not.toContain('A server');
  expect(box.state(session)?.background).toHaveLength(1);
});

test('a turn of its own that is cut is carried on with as well', async () => {
  const hand = handAgent();
  const box = await runningBox(hand.agent);
  const { id } = box.open('hello');
  await hand.gave(1);
  hand.tell(opened, ended([id]), { kind: 'turn-opened', by: 'agent' }, died);
  await hand.gave(2);
  expect(hand.given[1]?.text).toContain('It broke.');
});
