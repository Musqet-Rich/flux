// @full-writes
import { expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { fullDisk } from '../../test/full-disk.ts';
import { ended, handAgent } from '../../test/hand-agent.ts';
import { never, say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { watchedAgent } from '../../test/watched-agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const work = '00000000-0000-4000-8000-000000000001';
const slow = byText({ hello: [say('I begin.'), { do: 'wait', until: never }] });

const stop = (box: RunningBox, session: string, turn: string): string =>
  box.command('session.stop', { turn }, { to: session });

// Until the agent has read the message and said something.
const begun = async (box: RunningBox, session: string): Promise<string> => {
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  return box.running(session);
};

// All results of a command, in order.
const results = (box: RunningBox, id: string): string[] =>
  box
    .bodies('command.result')
    .filter((one) => one.id === id)
    .map(({ state, code }) => [state, code ?? ''].join(' ').trim());

test('a stop ends the turn, and what waits is held until somebody writes', async () => {
  const stopped = Promise.withResolvers<'stopped'>();
  const box = await runningBox(scriptedAgent(slow, { stop: () => stopped.promise }));
  const { session, id } = box.open('hello');
  const turn = await begun(box, session);
  const second = box.send(session, 'second');
  const command = stop(box, session, turn);
  expect(results(box, command)).toEqual(['started']);
  expect(box.state(session)?.doing).toBe('stop');
  expect(box.queue(session)).toMatchObject([{ id: second, status: 'held' }]);
  stopped.resolve('stopped');
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ turn, how: 'stopped', read: [id] }]);
  expect(results(box, command)).toEqual(['started', 'done']);
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null });
  const third = box.send(session, 'third');
  await box.turns(session, 3);
  expect(box.bodies('turn.ended', session).map(({ read }) => read)).toEqual([
    [id],
    [second],
    [third],
  ]);
});

test('a stop is for one turn, and for one that runs', async () => {
  const box = await runningBox(scriptedAgent(slow));
  const { session } = box.open('hello');
  const turn = await box.running(session);
  const other = stop(box, session, work);
  const [first, again] = [stop(box, session, turn), stop(box, session, turn)];
  await box.turns(session, 1);
  const late = stop(box, session, turn);
  expect([other, first, again, late].map((id) => results(box, id))).toEqual([
    ['refused not_possible'],
    ['started', 'done'],
    ['refused not_possible'],
    ['refused not_possible'],
  ]);
});

test('an agent that does not stop is ended, and what it still says counts no more', async () => {
  const agent = watchedAgent(scriptedAgent(slow, { stop: () => Promise.resolve('killed') }));
  const box = await runningBox(agent.watched);
  const { session, id } = box.open('hello');
  const turn = await begun(box, session);
  const command = stop(box, session, turn);
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'stopped', read: [id] }]);
  expect(results(box, command)).toEqual(['started', 'done']);
  expect(box.bodies('note', session)).toHaveLength(1);
  expect(box.state(session)).toMatchObject({ run: 'finished', doing: 'none' });
  expect(agent.running()).toBe(0);
  box.send(session, 'more');
  await box.turns(session, 2);
  expect(agent.starts).toHaveLength(2);
});

test('a message written during a stop goes on when it is over', async () => {
  const stopped = Promise.withResolvers<'stopped'>();
  const box = await runningBox(scriptedAgent(slow, { stop: () => stopped.promise }));
  const { session, id } = box.open('hello');
  const turn = await begun(box, session);
  const second = box.send(session, 'second');
  stop(box, session, turn);
  const third = box.send(session, 'third');
  expect(box.bodies('msg.user', session)).toHaveLength(1);
  stopped.resolve('stopped');
  await box.turns(session, 3);
  expect(box.bodies('msg.user', session).map((one) => one.id)).toEqual([id, second, third]);
});

test('a stop while the agent starts gives it nothing', async () => {
  const ready = Promise.withResolvers<void>();
  const given: string[] = [];
  const agent = scriptedAgent((messages) => {
    given.push(...messages.map(({ text }) => text));
    return [];
  });
  const box = await runningBox(watchedAgent(agent, ready.promise).watched);
  const { session, id } = box.open('hello');
  const command = stop(box, session, await box.running(session));
  ready.resolve();
  await box.turns(session, 1);
  expect(given).toEqual([]);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'stopped', read: [] }]);
  expect(results(box, command)).toEqual(['started', 'done']);
  expect(box.queue(session)).toMatchObject([{ id, mode: 'steer', status: 'held' }]);
});

test('a message dropped unread is held, and answered once by another process later', async () => {
  const box = await runningBox(scriptedAgent(() => [say('Here.')]));
  const { session, id } = box.open('hello');
  const turn = await box.running(session);
  // Given by now, and the agent has not opened its turn.
  await box.until(() => box.bodies('msg.user', session).length > 0);
  stop(box, session, turn);
  await box.turns(session, 1);
  expect(box.queue(session)).toMatchObject([{ id, status: 'held' }]);
  const more = box.send(session, 'more');
  await box.turns(session, 3);
  expect(box.bodies('turn.ended', session).map(({ how, read }) => [how, read])).toEqual([
    ['stopped', []],
    ['finished', [id]],
    ['finished', [more]],
  ]);
});

test('after a stop, turns that the agent opens by itself are stopped until somebody writes', async () => {
  const over = Promise.withResolvers<void>();
  const again = Promise.withResolvers<void>();
  const steps = byText({
    hello: [
      { do: 'background', id: work, until: over.promise, reply: [say('It ended.')] },
      { do: 'wait', until: never },
    ],
    more: [{ do: 'background', id: work, until: again.promise, reply: [say('Again.')] }],
  });
  const box = await runningBox(scriptedAgent(steps));
  const { session } = box.open('hello');
  const turn = await box.running(session);
  await box.until(() => Array.isArray(box.state(session)?.background));
  stop(box, session, turn);
  await box.turns(session, 1);
  // The work goes on.
  expect(box.state(session)?.background).toHaveLength(1);
  over.resolve();
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session)[1]).toMatchObject({ how: 'stopped', read: [] });
  expect(box.bodies('msg.agent', session)).toEqual([]);
  box.send(session, 'more');
  await box.turns(session, 3);
  again.resolve();
  await box.turns(session, 4);
  expect(box.bodies('msg.agent', session).map(({ text }) => text)).toEqual(['Again.']);
});

test('a stop that cannot be written is not done, and tried again', async () => {
  const disk = fullDisk((kinds) => kinds.includes('command.result'));
  disk.full = false;
  const box = await runningBox(scriptedAgent(slow), { around: disk.around });
  const { session } = box.open('hello');
  const turn = await box.running(session);
  disk.full = true;
  const command = stop(box, session, turn);
  expect(results(box, command)).toEqual([]);
  expect(box.state(session)?.doing).toBe('turn');
  disk.full = false;
  box.sessions.look();
  await box.turns(session, 1);
  expect(results(box, command)).toEqual(['started', 'done']);
});

test('a session deleted during its turn is stopped, and its agent ended', async () => {
  const agent = watchedAgent(scriptedAgent(slow));
  const box = await runningBox(agent.watched);
  const { session } = box.open('hello');
  await begun(box, session);
  const second = box.send(session, 'second');
  box.store.append([{ kind: 'session.deleted', session, body: { deleted: true } }]);
  box.sessions.look();
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'stopped' }]);
  expect(agent.running()).toBe(0);
  expect(box.queue(session)).toMatchObject([{ id: second, status: 'held' }]);
});

test('work that was left running can be stopped by its id', async () => {
  const steps = byText({ hello: [{ do: 'background', id: work, until: never, reply: [] }] });
  const box = await runningBox(scriptedAgent(steps));
  const { session } = box.open('hello');
  await box.turns(session, 1);
  const other = box.command('task.stop', { task: 'other' }, { to: session });
  const command = box.command('task.stop', { task: work }, { to: session });
  await box.until(() => results(box, command).length === 2);
  expect(results(box, command)).toEqual(['started', 'done']);
  expect(results(box, other)).toEqual(['refused not_possible']);
  expect(box.state(session)?.background).toBeNull();
});

test('work that the agent does not stop is told as failed', async () => {
  const hand = handAgent();
  const box = await runningBox(hand.agent);
  const { session, id } = box.open('hello');
  await hand.gave(1);
  const left = [{ id: work, description: 'Tests' }];
  hand.tell(
    { kind: 'turn-opened', by: 'message' },
    { kind: 'background', work: left },
    ended([id]),
  );
  const command = box.command('task.stop', { task: work }, { to: session });
  await box.until(() => results(box, command).length === 2);
  expect(results(box, command)).toEqual(['started', 'failed agent']);
});

test('going on lets go of what is held, and else tells the agent to carry on', async () => {
  const box = await runningBox(scriptedAgent(slow));
  const { session } = box.open('hello');
  const turn = await begun(box, session);
  const early = box.command('session.continue', {}, { to: session });
  const second = box.send(session, 'second');
  stop(box, session, turn);
  await box.turns(session, 1);
  const goOn = box.command('session.continue', {}, { to: session });
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session)[1]).toMatchObject({ read: [second] });
  const more = box.command('session.continue', {}, { to: session });
  const again = box.command('session.continue', {}, { to: session });
  await box.turns(session, 3);
  expect([early, goOn, more, again].map((id) => results(box, id))).toEqual([
    ['refused not_possible'],
    ['done'],
    ['done'],
    ['done'],
  ]);
  expect(box.bodies('msg.user', session).map(({ from }) => from)).toEqual([
    'operator',
    'operator',
    'flux',
  ]);
});

test('an agent that asks for permission after all is told to ask in the chat', async () => {
  const answers: unknown[] = [];
  const hand = handAgent({
    answer: (id, answer) => {
      answers.push([id, answer]);
    },
  });
  const box = await runningBox(hand.agent);
  box.open('hello');
  await hand.gave(1);
  hand.tell(
    { kind: 'turn-opened', by: 'message' },
    { kind: 'permission-asked', id: 'a', tool: 'Bash', input: {} },
  );
  expect(answers).toMatchObject([['a', { allow: false }]]);
});

test('a turn that is being cut cannot be stopped any more', async () => {
  const [ending, gone] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const end = (): Promise<void> => {
    ending.resolve();
    return gone.promise;
  };
  const box = await runningBox(handAgent({ send: () => 'repeat', end }).agent);
  const { session } = box.open('hello');
  const turn = await box.running(session);
  await ending.promise;
  const command = stop(box, session, turn);
  gone.resolve();
  await box.turns(session, 1);
  expect(results(box, command)).toEqual(['refused not_possible']);
});

test('what an agent says nothing of after a stop is looked up once it is gone', async () => {
  const hand = handAgent({ stop: () => Promise.resolve() });
  const { watched, starts } = watchedAgent(hand.agent);
  const box = await runningBox(watched);
  const { session, id } = box.open('hello');
  await hand.gave(1);
  stop(box, session, await box.running(session));
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'stopped', read: [] }]);
  expect(box.queue(session)).toMatchObject([{ id, status: 'held' }]);
  box.send(session, 'more');
  await hand.gave(2);
  expect(starts).toHaveLength(2);
});
