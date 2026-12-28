import { expect, test } from 'vitest';

import type { Agent, AgentEvent, AgentSession, AgentStart } from './agent.ts';
import { AgentGoneError } from './agent-gone-error.ts';
import { NoHistoryError } from './no-history-error.ts';
import type { Script, Step } from './script.ts';
import { scriptedAgent } from './scripted-agent.ts';

interface Running {
  readonly session: AgentSession;
  readonly events: AgentEvent[];
  // Resolves with the first event of this kind that nobody has waited for yet.
  readonly next: <K extends AgentEvent['kind']>(kind: K) => Promise<AgentEvent & { kind: K }>;
}

const open = async (agent: Agent, more: Partial<AgentStart> = {}): Promise<Running> => {
  const events: AgentEvent[] = [];
  const taken = new Set<AgentEvent>();
  let wake = Promise.withResolvers<void>();
  const next = async (kind: AgentEvent['kind']): Promise<AgentEvent> => {
    const found = events.find((event) => event.kind === kind && !taken.has(event));
    if (found) {
      taken.add(found);
      return found;
    }
    await wake.promise;
    return next(kind);
  };
  const session = await agent.start({
    folder: '/work',
    model: 'large',
    permission: 'allow-all',
    env: {},
    onEvent: (event) => {
      events.push(event);
      wake.resolve();
      wake = Promise.withResolvers();
    },
    ...more,
  });
  return { session, events, next: next as Running['next'] };
};

const never = new Promise<never>(() => {});
const say = (text: string): Step => ({ do: 'say', text });
// Steps by message id; a message not named here ends its turn at once.
const byId =
  (steps: Readonly<Record<string, readonly Step[]>>): Script =>
  ([message]) =>
    steps[message?.id ?? ''] ?? [];
const kinds = (events: readonly AgentEvent[]): string[] =>
  events.map((event) => (event.kind === 'message' ? `${event.id} ${event.state}` : event.kind));

test('a message opens a turn that ends by naming it, with what it used', async () => {
  const usage = { model: 'large', input: 7 };
  const agent = scriptedAgent(([m]) => [say(`re: ${String(m?.text)}`), { do: 'use', usage }]);
  const { session, events, next } = await open(agent);
  expect(session.send({ id: 'a', text: 'hello' })).toBe('given');
  expect(await next('turn-ended')).toEqual({
    kind: 'turn-ended',
    how: 'finished',
    answered: ['a'],
    usage: [usage],
  });
  expect(kinds(events)).toEqual([
    'a waiting',
    'turn-opened',
    'a read',
    'text-part',
    'text',
    'turn-ended',
  ]);
  expect(await session.takeUsage()).toEqual([]);
  expect(await session.contextSize()).toEqual({ size: 7, window: 1_000_000 });
});

test('a message sent during a tool call is read in the same turn', async () => {
  const tool = Promise.withResolvers<void>();
  const agent = scriptedAgent(
    byId({ a: [{ do: 'tool', tool: 'run', output: 'ok', until: tool.promise }], b: [say('b')] }),
  );
  const { session, next } = await open(agent);
  session.send({ id: 'a', text: '' });
  await next('tool-started');
  session.send({ id: 'b', text: '' });
  tool.resolve();
  expect(await next('turn-ended')).toMatchObject({ answered: ['a', 'b'] });
});

test('without steering it waits for a turn of its own', async () => {
  const tool = Promise.withResolvers<void>();
  const agent = scriptedAgent(
    byId({ a: [{ do: 'tool', tool: 'run', output: '', until: tool.promise }] }),
    { steer: false },
  );
  const { session, next } = await open(agent);
  session.send({ id: 'a', text: '' });
  await next('tool-started');
  session.send({ id: 'b', text: '' });
  tool.resolve();
  expect(await next('turn-ended')).toMatchObject({ answered: ['a'] });
  expect(await next('turn-ended')).toMatchObject({ answered: ['b'] });
});

test('a stop drops what is unread, ends the turn, and the next message runs', async () => {
  const agent = scriptedAgent(byId({ a: [{ do: 'wait', until: never }] }));
  const { session, events, next } = await open(agent);
  session.send({ id: 'a', text: '' });
  await next('turn-opened');
  session.send({ id: 'b', text: '' });
  session.send({ id: 'c', text: '' });
  expect(await session.cancel('b')).toBe(true);
  expect(await session.cancel('b')).toBe(false);
  await session.stop();
  expect(await next('turn-ended')).toMatchObject({ how: 'stopped', answered: ['a'] });
  expect(kinds(events).slice(-3)).toEqual(['b dropped', 'c dropped', 'turn-ended']);
  // Dropped is not read, so the same message can be given again.
  expect(session.send({ id: 'b', text: '' })).toBe('given');
  expect(await next('turn-ended')).toMatchObject({ how: 'finished', answered: ['b'] });
});

test('a stop before the turn was seen to open leaves no trace of a turn', async () => {
  const { session, events } = await open(scriptedAgent(() => [say('no')]));
  session.send({ id: 'a', text: '' });
  await session.stop();
  await session.stop();
  expect(kinds(events)).toEqual(['a waiting', 'a dropped']);
});

test('background work outlives a stop and opens a turn that answers no message', async () => {
  const work = Promise.withResolvers<void>();
  const agent = scriptedAgent(() => [
    { do: 'background', id: 'build', until: work.promise, reply: [say('built')] },
    { do: 'wait', until: never },
  ]);
  const { session, events, next } = await open(agent);
  session.send({ id: 'a', text: '' });
  expect(await next('background')).toMatchObject({ work: [{ id: 'build' }] });
  await session.stop();
  await next('turn-opened');
  await next('turn-ended');
  work.resolve();
  expect(await next('turn-opened')).toEqual({ kind: 'turn-opened', by: 'agent' });
  expect(await next('turn-ended')).toMatchObject({ how: 'finished', answered: [] });
  expect(events.findLast((event) => event.kind === 'background')).toMatchObject({ work: [] });
});

test('background work stopped by hand opens no turn', async () => {
  const work = Promise.withResolvers<void>();
  const agent = scriptedAgent(
    byId({ a: [{ do: 'background', id: 'build', until: work.promise, reply: [] }] }),
  );
  const { session, events, next } = await open(agent);
  session.send({ id: 'a', text: '' });
  await next('turn-ended');
  await session.stopBackground('build');
  work.resolve();
  session.send({ id: 'b', text: '' });
  await next('turn-ended');
  expect(events.filter((event) => event.kind === 'turn-opened')).toHaveLength(2);
});

test('a permission question is asked only in ask mode, and a no reaches the agent', async () => {
  const steps: Step[] = [{ do: 'tool', tool: 'run', input: { x: 1 }, output: 'done', ask: true }];
  const asking = await open(
    scriptedAgent(() => steps),
    { permission: 'ask' },
  );
  asking.session.send({ id: 'a', text: '' });
  const first = await asking.next('permission-asked');
  expect(first).toMatchObject({ tool: 'run', input: { x: 1 } });
  asking.session.answer(first.id, { allow: false, reason: 'not now' });
  expect(await asking.next('tool-ended')).toMatchObject({ output: 'not now', failed: true });
  asking.session.send({ id: 'b', text: '' });
  asking.session.answer((await asking.next('permission-asked')).id, { allow: true });
  expect(await asking.next('tool-ended')).toMatchObject({ output: 'done', failed: false });

  const free = await open(scriptedAgent(() => steps));
  free.session.send({ id: 'a', text: '' });
  await free.next('turn-ended');
  expect(kinds(free.events)).not.toContain('permission-asked');
});

test('a stop while a question is open ends the turn, and no tool result follows', async () => {
  const agent = scriptedAgent(() => [{ do: 'tool', tool: 'run', output: '', ask: true }]);
  const { session, events, next } = await open(agent, { permission: 'ask' });
  session.send({ id: 'a', text: '' });
  const { id } = await next('permission-asked');
  await session.stop();
  session.answer(id, { allow: true });
  await session.contextSize();
  expect(kinds(events).at(-1)).toBe('turn-ended');
});

test('a crash gives no turn-ended, and the history tells what was read', async () => {
  const agent = scriptedAgent(byId({ a: [{ do: 'wait', until: never }] }));
  const first = await open(agent);
  first.session.send({ id: 'a', text: '' });
  await first.next('turn-opened');
  first.session.send({ id: 'b', text: '' });
  await first.session.end();
  expect(await first.next('exited')).toMatchObject({ how: 'ended' });
  expect(kinds(first.events)).not.toContain('turn-ended');
  expect(await agent.history({ session: first.session.id })).toEqual({ read: new Set(['a']) });

  const second = await open(agent, { resume: first.session.id });
  expect(second.session.id).toBe(first.session.id);
  expect(second.session.send({ id: 'a', text: '' })).toBe('repeat');
  expect(second.session.send({ id: 'b', text: '' })).toBe('given');
  expect(await second.next('turn-ended')).toMatchObject({ answered: ['b'] });
  expect(kinds(second.events)).not.toContain('a waiting');
});

test('after it died everything but end is refused', async () => {
  const { session, next } = await open(scriptedAgent(() => [{ do: 'crash' }]));
  session.send({ id: 'a', text: '' });
  expect(await next('exited')).toMatchObject({ how: 'died' });
  expect(() => session.send({ id: 'b', text: '' })).toThrow(AgentGoneError);
  await expect(session.stop()).rejects.toThrow(AgentGoneError);
  await expect(session.end()).resolves.toBeUndefined();
});

test('resuming a session it does not know fails', async () => {
  const agent = scriptedAgent(() => []);
  await expect(open(agent, { resume: 'gone' })).rejects.toThrow(NoHistoryError);
  expect(await agent.history({ session: 'gone' })).toBeUndefined();
});

test('running out and failing end the turn as what they are', async () => {
  const agent = scriptedAgent(
    byId({
      a: [{ do: 'run-out', resetsAt: 5 }, say('no')],
      b: [{ do: 'fail', reason: 'broken' }],
    }),
  );
  const { session, next } = await open(agent);
  session.send({ id: 'a', text: '' });
  expect(await next('account-out')).toEqual({ kind: 'account-out', resetsAt: 5 });
  expect(await next('turn-ended')).toMatchObject({ how: 'out' });
  session.send({ id: 'b', text: '' });
  expect(await next('turn-ended')).toMatchObject({ how: 'failed', reason: 'broken' });
});

test('compacting works between turns only, and says so when it cannot', async () => {
  const agent = scriptedAgent(
    byId({
      a: [{ do: 'use', usage: { model: 'large', input: 1000 } }],
      b: [
        { do: 'compact', before: 100, after: 50 },
        { do: 'wait', until: never },
      ],
    }),
  );
  const { session, next } = await open(agent, { compactAt: 200_000 });
  expect(await session.compact('ids')).toMatchObject({ ok: false });
  session.send({ id: 'a', text: '' });
  await next('turn-ended');
  expect(await session.compact('ids')).toEqual({ ok: true, before: 1000, after: 100 });
  expect(await session.contextSize()).toMatchObject({ size: 100, compactsAt: 200_000 });
  await next('compacted');
  session.send({ id: 'b', text: '' });
  expect(await next('compacted')).toMatchObject({ before: 100, after: 50 });
  expect(await session.compact('ids')).toMatchObject({ ok: false });
});

test('a changed model is reported', async () => {
  const { session, events } = await open(scriptedAgent(() => []));
  await session.setModel('small');
  await session.setEffort('low');
  expect(events).toEqual([{ kind: 'model', model: 'small' }]);
});
