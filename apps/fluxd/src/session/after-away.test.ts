// @full-writes
import { setImmediate as round } from 'node:timers/promises';
import { expect, test, vi } from 'vitest';

import { awayTimes, awayWorld, hasBegun } from '../../test/away-world.ts';
import { byText } from '../../test/by-text.ts';
import { refusingStore } from '../../test/refusing-store.ts';
import { never, say } from '../../test/running-agent.ts';
import { forgetfulAgent } from '../../test/watched-agent.ts';
import type { Script } from '../agent/script.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import { DiskFullError } from '../log/disk-full-error.ts';

// What a start does with the sessions that the last fluxd left, after a long time away
// (4-session-life, 3.2).

const { minute, day, start } = awayTimes;
const quiet: Script = () => [];
const out: Script = () => [
  { do: 'end-turn', as: { how: 'out', why: 'service', reason: 'Out of reach.' } },
];

// An agent that never comes to the end of "hello", and what it was given.
const busyAgent = (): { agent: ReturnType<typeof scriptedAgent>; given: string[] } => {
  const given: string[] = [];
  const steps = byText({ hello: [say('I begin.'), { do: 'wait', until: never }] });
  const agent = scriptedAgent((messages) => {
    given.push(...messages.map(({ text }) => text));
    return steps(messages);
  });
  return { agent, given };
};

const asks = { run: 'needs_you', why: 'away', doing: 'none' };

test('after a day the person is asked, and one tap has it carry on and frees the queue', async () => {
  const { agent, given } = busyAgent();
  const { box, startAgain } = await awayWorld(agent);
  const { session, id } = box.open('hello');
  await hasBegun(box, session);
  const second = box.send(session, 'second');
  const next = await startAgain(day + minute);
  await next.turns(session, 1);
  expect(next.state(session)).toMatchObject({
    ...asks,
    awaySince: start,
    since: start + day + minute,
  });
  expect(next.bodies('turn.ended', session)).toMatchObject([{ how: 'cut', read: [id] }]);
  expect(next.queue(session)).toMatchObject([
    { from: 'flux', status: 'held' },
    { id: second, status: 'held' },
  ]);
  expect(next.sessions.isTakenUp()).toBe(true);
  expect(given).toEqual(['hello']);
  next.command('session.continue', {}, { to: session });
  await next.turns(session, 3);
  expect(given).toEqual(['hello', expect.stringContaining('fluxd was ended'), 'second']);
  expect(next.state(session)).toMatchObject({ run: 'finished', why: null });
});

test.each([
  ['less than a day', 'ask-after-24h', day - minute],
  ['long, but it always carries on', 'carry-on', 400 * day],
] as const)('%s: it carries on by itself', async (_, setting, after) => {
  const { agent, given } = busyAgent();
  const { box, set, startAgain } = await awayWorld(agent);
  set(setting);
  const { session } = box.open('hello');
  await hasBegun(box, session);
  const next = await startAgain(after);
  await next.turns(session, 2);
  expect(given).toEqual(['hello', expect.stringContaining('carry on')]);
  expect(next.bodies('session.state', session).map(({ why }) => why)).not.toContain('away');
});

test('"Always ask" asks after a moment as well, such as a crash', async () => {
  const { agent, given } = busyAgent();
  const { box, set, startAgain } = await awayWorld(agent);
  set('ask');
  const { session } = box.open('hello');
  await hasBegun(box, session);
  const next = await startAgain(1000);
  await next.turns(session, 1);
  expect(next.state(session)).toMatchObject(asks);
  expect(given).toHaveLength(1);
});

test('after an update it carries on by itself, also with "Always ask"', async () => {
  const { agent, given } = busyAgent();
  const { box, set, markUpdate, startAgain } = await awayWorld(agent);
  set('ask');
  const { session } = box.open('hello');
  await hasBegun(box, session);
  markUpdate();
  const next = await startAgain(minute);
  await next.turns(session, 2);
  expect(given).toEqual(['hello', expect.stringContaining('carry on')]);
});

test('what only waited is held, and goes once the person says so', async () => {
  const lives = [out, quiet];
  const agent = scriptedAgent((messages) => lives.shift()?.(messages) as []);
  const { box, startAgain } = await awayWorld(agent);
  const { session } = box.open('hello');
  await box.turns(session, 1);
  expect(box.queue(session)).toMatchObject([{ from: 'flux', status: 'waiting' }]);
  const next = await startAgain(2 * day);
  expect(next.state(session)).toMatchObject({ ...asks, awaySince: start });
  expect(next.queue(session)).toMatchObject([{ from: 'flux', status: 'held' }]);
  next.command('session.continue', {}, { to: session });
  await next.turns(session, 2);
  expect(next.state(session)).toMatchObject({ run: 'finished' });
});

test('a session with nothing to go on with does not ask', async () => {
  const { box, startAgain } = await awayWorld(scriptedAgent(() => []));
  const { session } = box.open('hello');
  await box.turns(session, 1);
  const next = await startAgain(30 * day);
  next.sessions.look();
  expect(next.state(session)).toMatchObject({ run: 'finished' });
  expect(next.sessions.isTakenUp()).toBe(true);
});

test('ended again and again while it asks, nothing more comes of it', async () => {
  const { agent, given } = busyAgent();
  const world = await awayWorld(agent);
  const { session } = world.box.open('hello');
  await hasBegun(world.box, session);
  const next = await world.startAgain(2 * day);
  await next.turns(session, 1);
  const before = next.store.values('session.state', session)[0];
  await next.sessions.close();
  const third = await world.startAgain(2 * day);
  const last = await world.startAgain(1000);
  expect(third.store.values('session.state', session)[0]).toEqual(before);
  expect(last.queue(session)).toMatchObject([{ from: 'flux', status: 'held' }]);
  expect(given).toHaveLength(1);
});

test('ended before that is written, the next start still asks', async () => {
  const { agent, given } = busyAgent();
  const { box, startAgain } = await awayWorld(agent);
  const { session } = box.open('hello');
  await hasBegun(box, session);
  const full = await startAgain(2 * day, {
    around: (store) => ({
      ...store,
      append: () => {
        throw new DiskFullError(new Error('full'));
      },
    }),
  });
  await full.until(() => full.troubles.length > 0);
  // So the old note stays.
  expect(full.sessions.isTakenUp()).toBe(false);
  await full.sessions.close();
  const next = await startAgain(1000);
  await next.turns(session, 1);
  expect(next.state(session)).toMatchObject({ ...asks, awaySince: start });
  expect(given).toHaveLength(1);
});

test('while that cannot be written, what waits does not go out', async () => {
  const given: string[] = [];
  const agent = scriptedAgent((messages) => {
    given.push(...messages.map(({ text }) => text));
    return out(messages);
  });
  const { box, startAgain } = await awayWorld(agent);
  const { session } = box.open('hello');
  await box.turns(session, 1);
  const { around, free } = refusingStore('"why":"away"');
  const next = await startAgain(2 * day, { around });
  await next.until(() => next.troubles.length > 0);
  await round();
  expect(given).toEqual(['hello']);
  free();
  next.sessions.look();
  expect(next.state(session)).toMatchObject({ ...asks, awaySince: start });
  expect(next.sessions.isTakenUp()).toBe(true);
});

test('a message that was not read is held as well, and is then given once more', async () => {
  const given: string[] = [];
  // It says nothing of it, and its history is gone by the next start.
  const { agent, forget } = forgetfulAgent((messages) => {
    given.push(...messages.map(({ text }) => text));
    return [{ do: 'wait', until: never }];
  });
  const { box, startAgain } = await awayWorld(agent);
  const { session, id } = box.open('hello');
  // No write tells of that.
  await vi.waitFor(() => {
    expect(given).toHaveLength(1);
  });
  forget();
  const next = await startAgain(2 * day);
  await next.turns(session, 1);
  expect(next.state(session)).toMatchObject(asks);
  expect(next.queue(session)).toMatchObject([{ id, status: 'held' }]);
  next.command('session.continue', {}, { to: session });
  await vi.waitFor(() => {
    expect(given).toEqual(['hello', 'hello']);
  });
});

test('whoever writes to it since has it go on', async () => {
  const { agent, given } = busyAgent();
  const { box, startAgain } = await awayWorld(agent);
  const { session } = box.open('hello');
  await hasBegun(box, session);
  const next = await startAgain(2 * day);
  // Before the turn that was cut is closed.
  next.send(session, 'new');
  await next.turns(session, 3);
  expect(given).toEqual(['hello', expect.stringContaining('carry on'), 'new']);
});
