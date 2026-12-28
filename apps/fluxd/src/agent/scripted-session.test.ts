import { setImmediate } from 'node:timers/promises';
import { expect, test } from 'vitest';

import { byId, kinds, never, open, say } from '../../test/running-agent.ts';
import type { AgentEvent, SignInFound } from './agent.ts';
import { AgentGoneError } from './agent-gone-error.ts';
import { NoSignInAnswerError } from './no-sign-in-answer-error.ts';
import type { Step } from './script.ts';
import { scriptedAgent } from './scripted-agent.ts';
import { SessionRunningError } from './session-running-error.ts';

test('a session cannot be started twice, only again after its end', async () => {
  const agent = scriptedAgent(() => []);
  const { session } = await open(agent);
  await expect(open(agent, { session: session.id, resume: true })).rejects.toThrow(
    SessionRunningError,
  );
  await session.end();
  await expect(open(agent, { session: session.id, resume: true })).resolves.toBeDefined();
});

test('while a stop takes its time the turn is open, and a message sent then is kept', async () => {
  const stopping = Promise.withResolvers<'stopped'>();
  const agent = scriptedAgent(byId({ a: [{ do: 'wait', until: never }] }), {
    stop: () => stopping.promise,
  });
  const { session, events, next } = await open(agent);
  session.send({ id: 'a', text: '' });
  await next('turn-opened');
  const stops = [session.stop(), session.stop()];
  await session.contextSize();
  expect(session.send({ id: 'b', text: '' })).toBe('given');
  expect(kinds(events)).not.toContain('turn-ended');
  stopping.resolve('stopped');
  await Promise.all(stops);
  expect(await next('turn-ended')).toMatchObject({ how: 'stopped', answered: ['a'] });
  expect(await next('turn-ended')).toMatchObject({ how: 'finished', answered: ['b'] });
});

test('a stop that has to kill the agent gives exited and no turn-ended', async () => {
  const agent = scriptedAgent(() => [{ do: 'wait', until: never }], {
    stop: () => Promise.resolve('killed'),
  });
  const { session, events, next } = await open(agent);
  session.send({ id: 'a', text: '' });
  await next('turn-opened');
  await session.stop();
  expect(await next('exited')).toMatchObject({ how: 'died' });
  expect(kinds(events)).not.toContain('turn-ended');
});

test('a stop that is waiting resolves when the process ends', async () => {
  const agent = scriptedAgent(() => [{ do: 'wait', until: never }], { stop: () => never });
  const { session, next } = await open(agent);
  session.send({ id: 'a', text: '' });
  await next('turn-opened');
  const stop = session.stop();
  // By now the stop waits for the turn.
  await session.contextSize();
  await session.end();
  await expect(stop).resolves.toBeUndefined();
});

// Work has ended, and the turn that tells of it has not opened yet.
const whenWorkHasEnded =
  (act: () => void) =>
  (event: AgentEvent): void => {
    if (event.kind === 'background' && event.work.length === 0) queueMicrotask(act);
  };

test('a stop just before a turn of its own keeps what that turn will say', async () => {
  const work = Promise.withResolvers<void>();
  const agent = scriptedAgent(
    byId({ a: [{ do: 'background', id: 'build', until: work.promise, reply: [say('built')] }] }),
  );
  const stops: Promise<void>[] = [];
  const { session, next } = await open(
    agent,
    {},
    whenWorkHasEnded(() => {
      stops.push(session.stop());
    }),
  );
  session.send({ id: 'a', text: '' });
  await next('turn-ended');
  work.resolve();
  expect(await next('text')).toEqual({ kind: 'text', text: 'built' });
  expect(stops).toHaveLength(1);
});

test('a message read in a turn of its own is named by it', async () => {
  const tool = Promise.withResolvers<void>();
  const reply: Step[] = [{ do: 'tool', tool: 'run', output: '', until: tool.promise }];
  const agent = scriptedAgent(
    byId({ a: [{ do: 'background', id: 'build', until: Promise.resolve(), reply }] }),
  );
  const { session, next } = await open(agent);
  session.send({ id: 'a', text: '' });
  await next('tool-started');
  session.send({ id: 'b', text: '' });
  tool.resolve();
  expect(await next('turn-ended')).toMatchObject({ answered: ['a'] });
  expect(await next('turn-ended')).toMatchObject({ answered: ['b'] });
});

test('an agent that cannot compact or ask does neither', async () => {
  const agent = scriptedAgent(
    () => [
      { do: 'use', usage: { model: 'large', input: 1000 } },
      { do: 'compact', before: 1000, after: 1 },
      { do: 'tool', tool: 'run', output: 'done', ask: true },
    ],
    { features: { compact: false, permissionQuestions: false } },
  );
  const { session, events, next } = await open(agent, { permission: 'ask' });
  session.send({ id: 'a', text: '' });
  await next('turn-ended');
  expect(kinds(events)).not.toContain('permission-asked');
  expect(await session.compact('')).toMatchObject({ ok: false });
  expect(await session.contextSize()).toMatchObject({ size: 1000 });
});

test('a turn tells the files it changed and whether it was fast, once', async () => {
  const run = { do: 'tool', tool: 'write', output: '' } as const;
  const usage = { model: 'large' };
  const agent = scriptedAgent(
    byId({
      a: [
        { ...run, files: ['x', 'y'] },
        { ...run, files: ['x'] },
        { do: 'use', usage, fast: true },
        { do: 'use', usage, fast: false },
      ],
    }),
  );
  const { session, next } = await open(agent);
  session.send({ id: 'a', text: '' });
  expect(await next('turn-ended')).toMatchObject({ files: 2, fast: true });
  session.send({ id: 'b', text: '' });
  const second = await next('turn-ended');
  expect(second).not.toHaveProperty('files');
  expect(second).not.toHaveProperty('fast');
});

test('a step whose promise rejects ends the turn as failed', async () => {
  const until = Promise.reject(new TypeError('test broke'));
  const { session, next } = await open(scriptedAgent(() => [{ do: 'wait', until }]));
  session.send({ id: 'a', text: '' });
  const end = await next('turn-ended');
  expect(end).toMatchObject({ how: 'failed', why: 'other' });
  expect(end).toHaveProperty('reason', expect.stringContaining('test broke'));
});

test('a message still held is refused, and nothing is said after exited', async () => {
  const work = Promise.withResolvers<void>();
  const agent = scriptedAgent(() => [
    { do: 'background', id: 'build', until: work.promise, reply: [say('no')] },
    { do: 'wait', until: never },
  ]);
  const { session, events, next } = await open(agent);
  session.send({ id: 'a', text: '' });
  await next('background');
  session.send({ id: 'b', text: '' });
  expect(session.send({ id: 'b', text: '' })).toBe('repeat');
  await session.end();
  expect(() => {
    session.answer('any', { allow: true });
  }).toThrow(AgentGoneError);
  work.resolve();
  // Long enough for the work to be heard of, if it were.
  await setImmediate();
  expect(kinds(events).at(-1)).toBe('exited');
});

test('the sign-in it finds is what the test says, or no answer', async () => {
  const found: SignInFound = {
    pays: 'api',
    others: [{ kind: 'key', name: 'SOME_KEY', from: 'repo', file: '/work/settings.json' }],
  };
  const place = { folder: '/work', env: {} };
  const asking = (answer: SignInFound | 'no answer'): Promise<SignInFound> =>
    scriptedAgent(() => [], { signIn: () => answer }).signIn(place);
  await expect(asking(found)).resolves.toEqual(found);
  await expect(asking('no answer')).rejects.toThrow(NoSignInAnswerError);
  const ordinary = await scriptedAgent(() => []).signIn(place);
  expect(ordinary).toMatchObject({ pays: 'subscription', others: [] });
});
