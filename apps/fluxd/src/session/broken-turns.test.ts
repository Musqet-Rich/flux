import { expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { fullDisk } from '../../test/full-disk.ts';
import { never, say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import { watchedAgent, withHistory } from '../../test/watched-agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import type { Step } from '../agent/script.ts';
import { DiskFullError } from '../log/disk-full-error.ts';

test.each([
  ['limit', 'no_account'],
  ['signed-out', 'no_account'],
  ['billing', 'no_account'],
  ['service', 'service'],
] as const)('out of %s, nothing more is started', async (why, state) => {
  const agent = scriptedAgent(
    byText({ hello: [{ do: 'end-turn', as: { how: 'out', why, reason: 'No more.' } }] }),
  );
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)[0]).toMatchObject({ how: 'out', reason: why });
  expect(box.bodies('note', session)).toEqual([{ text: 'No more.' }]);
  expect(box.state(session)).toMatchObject({ run: 'waiting_for_account', why: state });
  box.send(session, 'more');
  expect(box.state(session)?.doing).toBe('none');
  expect(box.queue(session)).toMatchObject([{ status: 'waiting' }]);
});

test('a turn that failed needs the person', async () => {
  const reason = 'made up';
  const box = await runningBox(
    scriptedAgent(
      byText({ hello: [{ do: 'end-turn', as: { how: 'failed', why: 'other', reason } }] }),
    ),
  );
  const { session } = box.open('hello');
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)[0]).toMatchObject({ how: 'failed', reason: 'other' });
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'failed' });
});

test('an agent that dies after it read a message is not given it again', async () => {
  const box = await runningBox(
    scriptedAgent(byText({ hello: [say('I begin.'), { do: 'crash' }], next: [say('Here.')] })),
  );
  const { session, id } = box.open('hello');
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'cut', read: [id], unsure: [] }]);
  expect(box.bodies('note', session)).toEqual([{ text: 'scripted crash' }]);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'cut' });
  // Another process goes on with the same history.
  const next = box.send(session, 'next');
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session)[1]).toMatchObject({ how: 'finished', read: [next] });
  expect(box.bodies('msg.user', session)).toHaveLength(2);
  expect(box.bodies('note', session)).toHaveLength(1);
});

test('a message that was not read when the agent died is given again, before all others', async () => {
  const go = Promise.withResolvers<void>();
  const deaths: Step[] = [
    { do: 'wait', until: go.promise },
    { do: 'crash', unsaved: true },
  ];
  const box = await runningBox(scriptedAgent(() => deaths.splice(0)));
  const { session, id } = box.open('hello');
  await box.running(session);
  const second = box.send(session, 'second');
  const steer = box.send(session, 'steer', 'steer');
  go.resolve();
  await box.turns(session, 4);
  expect(box.bodies('turn.ended', session)).toMatchObject([
    { how: 'cut', read: [], unsure: [] },
    { how: 'finished', read: [id] },
    { how: 'finished', read: [steer] },
    { how: 'finished', read: [second] },
  ]);
  // Nobody had to look, and nothing says so.
  expect(box.bodies('session.state', session).map(({ run }) => run)).not.toContain('needs_you');
});

test('each message may be tried a second time', async () => {
  const crash: Step = { do: 'crash', unsaved: true };
  const lives: Step[][] = [[crash], [], [crash], []];
  const box = await runningBox(scriptedAgent(() => lives.splice(0, 1).flat()));
  const { session, id } = box.open('hello');
  const second = box.send(session, 'second');
  await box.turns(session, 4);
  expect(box.bodies('turn.ended', session).map(({ read }) => read)).toEqual([
    [],
    [id],
    [],
    [second],
  ]);
});

test('one that dies twice before it read anything leaves the queue to the person', async () => {
  const deaths: Step[] = [
    { do: 'crash', unsaved: true },
    { do: 'crash', unsaved: true },
  ];
  const box = await runningBox(scriptedAgent(() => deaths.splice(0, 1)));
  const { session, id } = box.open('hello');
  const second = box.send(session, 'second');
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ read: [] }, { read: [] }]);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'cut' });
  expect(box.queue(session)).toMatchObject([
    { id, mode: 'steer', status: 'held', turn: null, message: { text: 'hello' } },
    { id: second, status: 'held' },
  ]);
  // A new message lets go of them.
  const third = box.send(session, 'third');
  await box.turns(session, 5);
  expect(box.bodies('turn.ended', session).map(({ read }) => read)).toEqual([
    [],
    [],
    [id],
    [second],
    [third],
  ]);
});

const dying = scriptedAgent(byText({ hello: [{ do: 'crash', unsaved: true }] }));

test.each([
  ['cannot be understood', () => Promise.resolve({ read: new Set<string>(), doubtful: true })],
  ['cannot be looked at', () => Promise.reject(new Error('made up'))],
])('a message is not given again when the history %s', async (_, read) => {
  const box = await runningBox(withHistory(dying, read));
  const { session, id } = box.open('hello');
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)[0]).toMatchObject({ read: [], unsure: [id] });
  expect(box.queue(session)).toEqual([]);
});

test('an agent that cannot start holds the message and says why', async () => {
  const agent = { ...dying, start: () => Promise.reject(new Error('It is not installed.')) };
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)[0]).toMatchObject({ how: 'failed', read: [] });
  expect(box.bodies('note', session)).toEqual([{ text: 'It is not installed.' }]);
  expect(box.queue(session)).toMatchObject([{ id, status: 'held' }]);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'failed' });
});

const fails = (): Promise<never> => Promise.reject(new Error('made up'));

test('a message that no agent was handed is unread, whatever the history says', async () => {
  const agent = withHistory({ ...dying, start: fails }, fails);
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'failed', unsure: [] }]);
  expect(box.queue(session)).toMatchObject([{ id, status: 'held' }]);
});

test('a message is not given while it cannot be written that it is', async () => {
  const given: string[] = [];
  const agent = scriptedAgent((messages) => {
    given.push(...messages.map(({ text }) => text));
    return [];
  });
  const disk = fullDisk((kinds) => kinds.includes('msg.user'));
  const box = await runningBox(agent, { around: disk.around });
  const { session } = box.open('hello');
  await box.until(() => box.troubles.length > 0);
  expect(box.troubles[0]).toBeInstanceOf(DiskFullError);
  expect(box.queue(session)).toMatchObject([{ status: 'waiting' }]);
  expect(given).toEqual([]);
  disk.full = false;
  box.sessions.look();
  await box.turns(session, 1);
  expect(given).toEqual(['hello']);
});

test('closing while an agent starts leaves none behind', async () => {
  const starting = Promise.withResolvers<void>();
  const agent = watchedAgent(
    scriptedAgent(byText({ hello: [{ do: 'wait', until: never }] })),
    starting.promise,
  );
  const box = await runningBox(agent.watched);
  const { session } = box.open('hello');
  await box.running(session);
  const closed = box.sessions.close();
  starting.resolve();
  await closed;
  expect(agent.starts).toHaveLength(1);
  expect(agent.running()).toBe(0);
  expect(box.bodies('turn.ended', session)).toEqual([]);
});

test('what waited when fluxd ended runs when it starts again', async () => {
  const agent = scriptedAgent(() => [say('Here.')]);
  const disk = fullDisk((kinds) => kinds.includes('msg.user'));
  const box = await runningBox(agent, { around: disk.around });
  const { session, id } = box.open('hello');
  await box.sessions.close();
  const again = await runningBox(agent, { in: box.folder });
  await again.turns(session, 1);
  expect(again.bodies('turn.ended', session)).toMatchObject([{ read: [id] }]);
});

test('a turn that a fluxd that is gone left open is not taken for one that ended', async () => {
  const box = await runningBox(scriptedAgent(() => [{ do: 'wait', until: never }]));
  const { session } = box.open('hello');
  await box.running(session);
  box.send(session, 'second');
  await box.sessions.close();
  const again = await runningBox(
    scriptedAgent(() => []),
    { in: box.folder },
  );
  again.sessions.look();
  expect(again.bodies('msg.user', session)).toHaveLength(1);
  expect(again.state(session)?.doing).toBe('turn');
});
