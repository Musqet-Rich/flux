import { expect, test } from 'vitest';

import { awayTimes, awayWorld, hasBegun } from '../../test/away-world.ts';
import { byText } from '../../test/by-text.ts';
import { handRepos } from '../../test/hand-repos.ts';
import { never, say } from '../../test/running-agent.ts';
import { watchedAgent } from '../../test/watched-agent.ts';
import { REPO } from '../../test/worktree-world.ts';
import type { Script, Step } from '../agent/script.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

// What becomes of the sessions when the computer slept while they ran (4-session-life, 3.2).

const { minute, day, start } = awayTimes;
const asks = { run: 'needs_you', why: 'away', doing: 'none' };

const agentFor = (steps: Record<string, readonly Step[]>, given: string[] = []) => {
  const known = byText(steps);
  const script: Script = (messages) => {
    given.push(...messages.map(({ text }) => text));
    return known(messages);
  };
  return { ...watchedAgent(scriptedAgent(script)), given };
};

test('after a day the turn is cut, its agent ended, and the person asked', async () => {
  const { watched, running, given } = agentFor({
    hello: [say('I begin.'), { do: 'wait', until: never }],
  });
  const { box, sleep } = await awayWorld(watched);
  const { session } = box.open('hello');
  await hasBegun(box, session);
  box.send(session, 'second');
  sleep(day + minute);
  expect(box.sessions.isTakenUp()).toBe(false);
  await box.turns(session, 1);
  expect(box.state(session)).toMatchObject({ ...asks, awaySince: start });
  expect(box.sessions.isTakenUp()).toBe(true);
  expect(running()).toBe(0);
  box.command('session.continue', {}, { to: session });
  await box.turns(session, 3);
  expect(given).toEqual(['hello', expect.stringContaining('was away during'), 'second']);
});

test('the turn that is cut has what it cost, and the person is asked all the same', async () => {
  const { watched } = agentFor({
    hello: [
      { do: 'use', usage: { model: 'large', input: 12 } },
      say('I begin.'),
      { do: 'wait', until: never },
    ],
  });
  const { box, sleep } = await awayWorld(watched);
  const { session } = box.open('hello');
  await hasBegun(box, session);
  sleep(day + minute);
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)).toMatchObject([
    { how: 'cut', usage: [{ name: 'large', input: 12 }] },
  ]);
  expect(box.state(session)).toMatchObject({ ...asks, awaySince: start });
});

test('after a short sleep the turn goes on as if nothing was', async () => {
  const go = Promise.withResolvers<void>();
  const { watched, starts } = agentFor({
    hello: [say('I begin.'), { do: 'wait', until: go.promise }],
  });
  const { box, sleep } = await awayWorld(watched);
  const { session } = box.open('hello');
  await hasBegun(box, session);
  sleep(day - minute);
  expect(box.sessions.isTakenUp()).toBe(true);
  go.resolve();
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'finished' }]);
  expect(starts).toHaveLength(1);
});

test('what an agent left running goes on, as nothing there is to be asked', async () => {
  const work = '00000000-0000-4000-8000-000000000001';
  const { watched, running } = agentFor({
    hello: [{ do: 'background', id: work, until: never, reply: [] }],
  });
  const { box, sleep } = await awayWorld(watched);
  const { session } = box.open('hello');
  await box.turns(session, 1);
  sleep(2 * day);
  expect(box.state(session)).toMatchObject({ run: 'finished', background: [{ id: work }] });
  expect(running()).toBe(1);
});

test('a turn that is being stopped is stopped, and nobody is asked', async () => {
  const stop = Promise.withResolvers<'stopped'>();
  const agent = scriptedAgent(() => [say('I begin.'), { do: 'wait', until: never }], {
    stop: () => stop.promise,
  });
  const { box, sleep } = await awayWorld(agent);
  const { session } = box.open('hello');
  const turn = await box.running(session);
  box.command('session.stop', { turn }, { to: session });
  sleep(2 * day);
  expect(box.sessions.isTakenUp()).toBe(false);
  stop.resolve('stopped');
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'stopped' }]);
  expect(box.state(session)).toMatchObject({ run: 'finished' });
  expect(box.sessions.isTakenUp()).toBe(true);
});

test('a session that was deleted is not asked about', async () => {
  const { watched } = agentFor({ hello: [say('I begin.'), { do: 'wait', until: never }] });
  const { box, sleep } = await awayWorld(watched);
  const { session } = box.open('hello');
  await hasBegun(box, session);
  box.store.append([{ kind: 'session.deleted', session, body: { deleted: true } }]);
  sleep(2 * day);
  await box.turns(session, 1);
  expect(box.state(session)?.why).not.toBe('away');
  expect(box.sessions.isTakenUp()).toBe(true);
});

const PLACE = '/a/worktree';

test('a worktree that is being made is made, and then the person is asked', async () => {
  const hand = handRepos();
  const { watched, given } = agentFor({});
  const { box, sleep } = await awayWorld(watched, { repos: hand.repos });
  const { session } = box.open('hello', { repo: { remote: REPO } });
  await box.until(() => hand.asked.length > 0);
  sleep(2 * day);
  expect(box.sessions.isTakenUp()).toBe(false);
  hand.made(PLACE);
  await box.until(() => box.state(session)?.why === 'away');
  expect(box.state(session)).toMatchObject({ ...asks, folder: PLACE });
  expect(given).toEqual([]);
  box.command('session.continue', {}, { to: session });
  await box.turns(session, 1);
  expect(given).toEqual(['hello']);
});

test('one that was cut off by the end of fluxd is made once the person says so', async () => {
  const hand = handRepos();
  const { watched, given } = agentFor({});
  const { box, startAgain } = await awayWorld(watched, { repos: hand.repos });
  const { session } = box.open('hello', { repo: { remote: REPO } });
  await box.until(() => hand.asked.length > 0);
  const starting = startAgain(2 * day);
  // It is waited for, and as fluxd is ending nothing is written of it.
  hand.failed();
  const next = await starting;
  expect(next.state(session)).toMatchObject(asks);
  const third = await startAgain(1000);
  third.sessions.look();
  expect(hand.asked).toHaveLength(1);
  third.command('session.continue', {}, { to: session });
  await third.until(() => hand.asked.length > 1);
  hand.made(PLACE);
  await third.turns(session, 1);
  expect(given).toEqual(['hello']);
});
