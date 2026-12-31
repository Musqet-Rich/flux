// @full-writes
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { compactWorld } from '../../test/compact-world.ts';
import { fullDisk } from '../../test/full-disk.ts';
import { managedIn } from '../../test/managed-in.ts';
import { runningBox } from '../../test/running-box.ts';
import { forgetfulAgent } from '../../test/watched-agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import { sessionLog } from './session-log.ts';

const never = new Promise<number>(() => {});
const fill = { do: 'use', usage: { model: 'large', input: 250_000 } } as const;

// The same agent with its histories, for the fluxd that is gone and for the next one.
const agent = (after: () => Promise<number>): ReturnType<typeof scriptedAgent> =>
  scriptedAgent((messages) => messages.flatMap(({ text }) => (text === 'fill' ? [fill] : [])), {
    compact: after,
  });

test('a fluxd that dies while it compacts leaves a session that goes on', async () => {
  let left = never;
  const one = agent(() => left);
  const before = await runningBox(one);
  const { session } = before.open('fill');
  await before.turns(session, 1);
  const waits = before.send(session, 'more');
  await before.until(() => before.state(session)?.doing === 'compact');
  // Whatever its agent says now is not written, as if it had been killed.
  await before.sessions.close();
  expect(before.state(session)?.doing).toBe('compact');
  left = Promise.resolve(5000);
  const now = await runningBox(one, { in: before.folder });
  await now.turns(session, 2);
  expect(now.bodies('note', session).map(({ text }) => text)).toEqual([
    expect.stringContaining('fluxd was ended while it compacted'),
    'The context was compacted, from 250,000 to 5,000 tokens.',
  ]);
  expect(now.bodies('turn.ended', session).map(({ read }) => read)).toContainEqual([waits]);
  expect(now.state(session)).toMatchObject({ run: 'finished', why: null });
});

test('its agent gets the instructions again, as nobody heard whether it still finished that', async () => {
  const got: string[] = [];
  const one = scriptedAgent(
    (messages) => {
      got.push(...messages.map(({ text }) => text));
      return [];
    },
    { compact: () => never },
  );
  const before = await runningBox(one);
  before.store.append([{ kind: 'setting', body: { name: 'instructions', value: 'Be brief.' } }]);
  const { session } = before.open('one');
  await before.turns(session, 1);
  before.command('session.compact', { wanted: true }, { to: session });
  await before.until(() => before.state(session)?.doing === 'compact');
  await before.sessions.close();
  const now = await runningBox(one, { in: before.folder });
  now.send(session, 'two');
  await now.turns(session, 2);
  now.send(session, 'three');
  await now.turns(session, 3);
  expect(got.map((text) => text.includes('Be brief.'))).toEqual([true, true, false]);
  // The chat says it once, as nothing new was given.
  const notes = now.bodies('note', session).filter(({ text }) => text.includes('instructions'));
  expect(notes).toHaveLength(1);
});

test('one that was asked for is not done again, as nobody knows how far it came', async () => {
  const one = agent(() => never);
  const before = await runningBox(one);
  const { session } = before.open('hello');
  await before.turns(session, 1);
  before.send(session, 'fill');
  await before.turns(session, 2);
  before.command('session.compact', { wanted: true }, { to: session });
  await before.until(() => before.state(session)?.doing === 'compact');
  await before.sessions.close();
  const now = await runningBox(one, { in: before.folder });
  await now.until(() => now.state(session)?.doing === 'none');
  now.sessions.look();
  await now.sessions.close();
  expect(now.state(session)).toMatchObject({ doing: 'none', run: 'finished', afterTurn: null });
  expect(now.bodies('note', session)).toHaveLength(1);
});

test('one that was being stopped is stopped, and whoever manages it hears of that', async () => {
  const one = scriptedAgent(() => [fill], { compact: () => never });
  const before = await runningBox(one);
  const { session, orderAll, order, stops } = managedIn(before);
  await orderAll('fill');
  before.command('session.compact', { wanted: true }, { to: session });
  await before.until(() => before.state(session)?.doing === 'compact');
  const waits = order('more');
  expect(stops.operator()).toBe('started');
  await before.sessions.close();
  expect(before.state(session)?.doing).toBe('compact');
  const now = await runningBox(one, { in: before.folder });
  await now.until(() => now.state(session)?.doing === 'none');
  expect(now.bodies('report', session).at(-1)).toMatchObject({
    code: 'stopped',
    status: expect.stringContaining('Stopped by the operator.') as string,
  });
  expect(now.bodies('command.result').at(-1)).toMatchObject({ state: 'done' });
  expect(now.queue(session)).toMatchObject([{ id: waits, status: 'held' }]);
});

test('one that waited for a turn that was cut is done by the next fluxd', async () => {
  const until = new Promise<void>(() => {});
  const one = scriptedAgent(() => [fill, { do: 'say', text: 'Yes.' }, { do: 'wait', until }], {
    compact: () => Promise.resolve(5000),
  });
  const before = await runningBox(one);
  const { session } = before.open('hello');
  await before.until(() => before.bodies('msg.agent', session).length === 1);
  before.command('session.compact', { wanted: true }, { to: session });
  await before.sessions.close();
  const now = await runningBox(one, { in: before.folder });
  await now.until(() => now.state(session)?.contextCompacted === 5000);
  expect(now.state(session)?.afterTurn).toBeNull();
});

test('what came of it waits for a disk that is full', async () => {
  const disk = fullDisk((kinds) => kinds.includes('note'));
  const { box } = await compactWorld({}, { around: disk.around });
  const { session } = box.open('250k');
  await box.turns(session, 1);
  const waits = box.send(session, '10k');
  await box.until(() => box.troubles.length > 0);
  expect(box.state(session)?.doing).toBe('compact');
  expect(box.queue(session)).toMatchObject([{ id: waits }]);
  disk.full = false;
  box.sessions.look();
  await box.turns(session, 2);
  expect(box.state(session)).toMatchObject({ doing: 'none', contextCompacted: 5000 });
});

test('a size that is out of date in the log is asked for anew, and nothing is compacted for it', async () => {
  const one = agent(() => never);
  const before = await runningBox(one);
  const { session } = before.open('hello');
  await before.turns(session, 1);
  await before.sessions.close();
  const log = sessionLog({ box: BOX, log: before.store, now: () => 1000 }, session);
  before.store.append([log.change({ context: 250_000 })]);
  const now = await runningBox(one, { in: before.folder });
  now.send(session, 'more');
  await now.turns(session, 2);
  expect(now.bodies('note', session)).toEqual([]);
  expect(now.state(session)).toMatchObject({ run: 'finished', why: null });
});

test('one that waited in a session with nothing else to do is done by the next fluxd', async () => {
  const one = agent(() => Promise.resolve(5000));
  const before = await runningBox(one);
  const { session } = before.open('fill');
  await before.turns(session, 1);
  await before.sessions.close();
  const log = sessionLog({ box: BOX, log: before.store, now: () => 1000 }, session);
  before.store.append([log.change({ afterTurn: { compact: { keep: null } } })]);
  const now = await runningBox(one, { in: before.folder });
  await now.until(() => now.state(session)?.contextCompacted === 5000);
  expect(now.state(session)?.afterTurn).toBeNull();
});

test('an agent whose history is lost has nothing to compact, and is not asked to', async () => {
  const { agent: one, forget } = forgetfulAgent(() => [fill]);
  const before = await runningBox(one);
  const { session } = before.open('hello');
  await before.turns(session, 1);
  await before.sessions.close();
  forget();
  const now = await runningBox(one, { in: before.folder });
  now.command('session.compact', { wanted: true }, { to: session });
  await now.until(() => now.bodies('note', session).length > 0);
  expect(now.bodies('note', session).at(-1)?.text).toBe('There is nothing to compact yet.');
  await now.until(() => now.state(session)?.doing === 'none');
  expect(now.state(session)).toMatchObject({ run: 'finished', why: null, afterTurn: null });
});
