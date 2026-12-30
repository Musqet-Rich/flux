// @full-writes
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { fullDisk } from '../../test/full-disk.ts';
import { ended, handAgent } from '../../test/hand-agent.ts';
import { entriesIn } from '../../test/entries-in.ts';
import { runningBox } from '../../test/running-box.ts';
import { watchedAgent, withHistory } from '../../test/watched-agent.ts';

const OTHER = 'other-box'.padEnd(22, '_');

test('a message that came too late for a turn is answered in the next, and given once', async () => {
  const { agent, given, gave, tell } = handAgent();
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  const second = box.send(session, 'second');
  await gave(1);
  // The agent had just begun one of its own, and did not read the message in it.
  tell({ kind: 'turn-opened', by: 'agent' }, { kind: 'text', text: 'Mine.' }, ended([]));
  expect(box.state(session)?.doing).toBe('none');
  expect(given.map((one) => one.id)).toEqual([id]);
  tell({ kind: 'turn-opened', by: 'message' }, { kind: 'text', text: 'Yours.' }, ended([id]));
  const turns = box.bodies('turn.ended', session);
  expect(turns.map(({ read }) => read)).toEqual([[], [id]]);
  expect(box.bodies('msg.agent', session)).toEqual([
    { turn: turns[0]?.turn, text: 'Mine.' },
    { turn: turns[1]?.turn, text: 'Yours.' },
  ]);
  await gave(2);
  expect(given.map((one) => one.id)).toEqual([id, second]);
});

test('a message that the agent dropped unread goes back to the queue, held', async () => {
  const { agent, gave, tell } = handAgent();
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  const second = box.send(session, 'second');
  await gave(1);
  tell(
    { kind: 'turn-opened', by: 'agent' },
    { kind: 'message', id, state: 'dropped' },
    { kind: 'message', id: 'of nobody', state: 'dropped' },
    ended([]),
  );
  // Before the one that waits, which is no word to go on with it.
  expect(box.queue(session)).toMatchObject([
    { id, mode: 'steer', status: 'held', turn: null, message: { text: 'hello' } },
    { id: second, status: 'waiting' },
  ]);
});

test('what a subagent says is not shown as the answer, and its tools count', async () => {
  const { agent, gave, tell } = handAgent();
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  await gave(1);
  tell(
    { kind: 'turn-opened', by: 'message' },
    { kind: 'tool-started', id: 'a', tool: 'Task', input: {} },
    { kind: 'text', text: 'To the agent.', within: 'a' },
    { kind: 'tool-started', id: 'b', tool: 'Bash', input: {}, within: 'a' },
    { kind: 'tool-ended', id: 'b', output: '', failed: false, within: 'a' },
    ended([id]),
  );
  await box.until(() => box.live.filter(({ topic }) => topic === 'tool').length > 1);
  expect(box.bodies('msg.agent', session)).toEqual([]);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ tools: 2 }]);
  // One that never said how it ended is not left running on the screen.
  expect(box.live.filter(({ topic }) => topic === 'tool')).toMatchObject([
    { data: { id: 'a', state: 'running' } },
    { data: { id: 'a', state: 'failed' } },
  ]);
});

test('an agent that dies between turns takes its background work with it', async () => {
  const { agent, gave, tell } = handAgent();
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  await gave(1);
  const work = { id: '00000000-0000-4000-8000-000000000001', description: 'Tests' };
  const sort = 'agent';
  tell(
    { kind: 'turn-opened', by: 'message' },
    {
      kind: 'background',
      work: [
        { ...work, sort },
        { id: '!', description: 'No id of ours' },
      ],
    },
    ended([id]),
  );
  expect(box.state(session)?.background).toEqual([
    { id: work.id, title: 'Tests', since: 1000, sort },
  ]);
  tell({ kind: 'exited', how: 'died', reason: 'made up' });
  expect(box.state(session)).toMatchObject({ run: 'finished', background: null });
  expect(box.bodies('turn.ended', session)).toHaveLength(1);
});

test('what an agent still says after its end counts no more', async () => {
  const { agent, gave, tell } = handAgent();
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  await gave(1);
  tell({ kind: 'exited', how: 'died', reason: 'made up' });
  tell({ kind: 'text', text: 'Late.' }, ended([]));
  await box.until(() => box.bodies('turn.ended', session).length > 0);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'cut' }]);
  expect(box.bodies('msg.agent', session)).toEqual([]);
});

test('whoever writes while a turn is being cut lets the session go on', async () => {
  const [ending, gone] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const end = (): Promise<void> => {
    ending.resolve();
    return gone.promise;
  };
  const { agent } = handAgent({ send: () => 'repeat', end });
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  await ending.promise;
  const more = box.send(session, 'more');
  gone.resolve();
  await box.until(() => box.bodies('turn.ended', session).length > 0);
  expect(box.bodies('queue', session).filter(({ status }) => status === 'held')).toEqual([]);
  expect(box.bodies('msg.user', session).map((one) => one.id)).toEqual([id, id]);
  expect(box.queue(session)).toMatchObject([{ id: more, status: 'waiting' }]);
});

test('closing while a turn is being cut writes nothing more, as after a crash', async () => {
  const ending = Promise.withResolvers<void>();
  const end = (): Promise<void> => {
    ending.resolve();
    return Promise.resolve();
  };
  const { agent } = handAgent({ send: () => 'repeat', end });
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  await ending.promise;
  await box.sessions.close();
  expect(box.bodies('turn.ended', session)).toEqual([]);
  expect(box.state(session)?.doing).toBe('turn');
});

test('what cannot be written between turns ends the agent, and the next message starts it', async () => {
  const { agent, gave, tell } = handAgent();
  const { watched, starts } = watchedAgent(agent);
  const disk = fullDisk((kinds) => kinds.join(' ') === 'session.state');
  disk.full = false;
  const box = await runningBox(watched, { around: disk.around });
  const { session, id } = box.open('hello');
  await gave(1);
  const work = { id: '00000000-0000-4000-8000-000000000001', description: 'Tests' };
  tell({ kind: 'turn-opened', by: 'message' }, { kind: 'background', work: [work] }, ended([id]));
  disk.full = true;
  tell({ kind: 'background', work: [] });
  expect(box.troubles).toHaveLength(1);
  disk.full = false;
  box.send(session, 'more');
  await gave(2);
  expect(starts).toHaveLength(2);
  // It went with the process.
  expect(box.state(session)).toMatchObject({ run: 'working', background: null });
});

test.each([
  ['deleted', { kind: 'session.deleted', body: { deleted: true } }],
  ['taken over', { kind: 'session.owner', term: 2, body: { box: OTHER, how: 'taken' } }],
] as const)(
  'a session that is %s during its turn starts no other',
  async (_, { body, ...draft }) => {
    const { agent, given, gave, tell } = handAgent();
    const box = await runningBox(agent);
    const { session, id } = box.open('hello');
    const second = box.send(session, 'second');
    await gave(1);
    const position = { log: box.store.log, seq: 1 };
    box.store.append([{ ...draft, session, body: { position, ...body } }]);
    tell({ kind: 'turn-opened', by: 'message' }, ended([id]));
    expect(box.bodies('turn.ended', session)).toHaveLength(1);
    box.sessions.look();
    expect(given.map((one) => one.id)).toEqual([id]);
    expect(box.bodies('msg.user', session).map((one) => one.id)).not.toContain(second);
  },
);

test('what waits in a session of another box is left to that box', async () => {
  const { agent, given } = handAgent();
  const disk = fullDisk((kinds) => kinds.includes('msg.user'));
  const box = await runningBox(agent, { around: disk.around });
  const { session } = box.open('hello');
  const { log } = box.store;
  const body = { box: OTHER, how: 'taken', position: { log, seq: box.store.last(log) } };
  box.store.append([{ kind: 'session.owner', session, term: 2, body }]);
  await box.sessions.close();
  const again = await runningBox(agent, { in: box.folder });
  again.sessions.look();
  expect(again.queue(session)).toHaveLength(1);
  expect(again.bodies('msg.user', session)).toEqual([]);
  expect(given).toEqual([]);
});

test('the history is read only once the process is gone', async () => {
  const gone = Promise.withResolvers<void>();
  const steps: string[] = [];
  const end = async (): Promise<void> => {
    await gone.promise;
    steps.push('gone');
  };
  const { agent, gave } = handAgent({ send: () => 'repeat', end });
  const history = (): Promise<{ read: Set<string>; doubtful: boolean }> => {
    steps.push('history');
    return Promise.resolve({ read: new Set(), doubtful: false });
  };
  const box = await runningBox({ ...agent, history });
  const { session } = box.open('hello');
  await gave(0);
  gone.resolve();
  await box.turns(session, 1);
  // The first is before the start.
  expect(steps).toEqual(['history', 'gone', 'history']);
});

test('what is left of a turn does not count for a later owner, not even for this box again', async () => {
  const { agent, gave, tell } = handAgent();
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  await gave(1);
  const { log } = box.store;
  const own = (term: number, by: string): void => {
    const position = { log, seq: box.store.last(log) };
    const body = { box: by, how: 'taken', position };
    box.store.append([{ kind: 'session.owner', session, term, body }]);
  };
  own(2, OTHER);
  own(3, BOX);
  tell({ kind: 'turn-opened', by: 'message' }, { kind: 'text', text: 'Late.' }, ended([id]));
  const terms = (kind: string): unknown[] =>
    entriesIn(join(box.folder, 'log.db'))
      .filter((one) => one.kind === kind)
      .map((one) => one.term);
  expect([terms('msg.agent'), terms('turn.ended')]).toEqual([[1], [1]]);
  // What the new owner begins with, and then a turn that is its own.
  const fresh = { ...box.state(session), doing: 'none', turn: null };
  box.store.append([{ kind: 'session.state', session, term: 3, body: fresh }]);
  box.command('session.send', { message: { text: 'more' }, mode: 'queue' }, { to: session });
  await gave(2);
  expect(terms('msg.user')).toEqual([1, 3]);
});

test('work of its own that was cut is carried on with, before a message that was not read', async () => {
  const { agent, given, gave, tell } = handAgent();
  const kept = { read: new Set<string>(), doubtful: false };
  const box = await runningBox(withHistory(agent, () => Promise.resolve(kept)));
  const { session, id } = box.open('hello');
  await gave(1);
  // The message came too late for both turns.
  const opened = { kind: 'turn-opened', by: 'agent' } as const;
  tell(opened, ended([]), opened, { kind: 'exited', how: 'died', reason: 'made up' });
  await gave(3);
  expect(box.state(session)?.turn?.openedBy).toBe('carry_on');
  expect(given[1]?.text).toContain('carry on');
  expect(given[2]?.id).toBe(id);
});

test('the size that an earlier process gives counts no more', async () => {
  const size = Promise.withResolvers<{ size: number; window: number }>();
  const { agent, gave, tell } = handAgent({ contextSize: () => size.promise });
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  await gave(1);
  tell({ kind: 'turn-opened', by: 'message' }, ended([id]));
  const before = box.store.last(box.store.log);
  tell({ kind: 'exited', how: 'died', reason: 'made up' });
  // It took nothing with it.
  expect(box.store.last(box.store.log)).toBe(before);
  box.send(session, 'more');
  await gave(2);
  size.resolve({ size: 7, window: 1000 });
  await box.sessions.close();
  expect(box.state(session)?.context).not.toBe(7);
});
