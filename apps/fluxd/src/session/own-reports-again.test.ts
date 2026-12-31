// @full-writes
import { expect, test } from 'vitest';

import { awayTimes, awayWorld } from '../../test/away-world.ts';
import { managedIn, obeys } from '../../test/managed-in.ts';
import { payingBox } from '../../test/paying-box.ts';
import { refusingStore } from '../../test/refusing-store.ts';
import { never, say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

// What Flux itself reports is there once, also if fluxd ended meanwhile or could not write it.

const { minute } = awayTimes;

test('a sign-in that was found needs the operator, and is told once', async () => {
  const { box, pass } = await payingBox(signIns.and(signIns.repoKey));
  const { session, order, told } = managedIn(box);
  order('go');
  await box.until(() => box.state(session)?.why === 'sign_in');
  expect(told()).toEqual(['sign_in operator']);
  pass(6 * minute);
  box.sessions.look();
  const next = await runningBox(
    scriptedAgent(obeys, { signIn: () => signIns.and(signIns.repoKey) }),
    {
      in: box.folder,
    },
  );
  next.sessions.look();
  await next.until(() => next.state(session)?.why === 'sign_in');
  expect(told(next)).toEqual(['sign_in operator']);
});

test('fluxd ends in the middle: it carries on, and once that is cut as well somebody is told, once', async () => {
  const agent = scriptedAgent(() => [say('I begin.'), { do: 'wait', until: never }]);
  const box = await runningBox(agent);
  const { session, begin, told } = managedIn(box);
  await begin('wait');
  await box.sessions.close();
  const second = await runningBox(agent, { in: box.folder });
  second.sessions.look();
  await second.until(() => second.bodies('msg.agent', session).length > 1);
  expect(told(second)).toEqual([]);
  await second.sessions.close();
  const third = await runningBox(agent, { in: box.folder });
  third.sessions.look();
  await third.until(() => third.state(session)?.why === 'cut');
  expect(told(third)).toEqual(['cut manager']);
  await third.sessions.close();
  const last = await runningBox(agent, { in: box.folder });
  last.sessions.look();
  expect(last.state(session)?.why).toBe('cut');
  expect(told(last)).toEqual(['cut manager']);
});

const managed = (box: RunningBox): string => {
  const { session, order } = managedIn(box);
  order('wait');
  return session;
};

test.each([
  ['one with a manager hears that a report of the turn that was cut is lost', managed, true],
  [
    'one without a manager makes no reports, so it hears nothing of them',
    (box: RunningBox): string => box.open('wait').session,
    false,
  ],
])('%s', async (_, begins, isTold) => {
  const agent = scriptedAgent(obeys);
  const box = await runningBox(agent);
  const session = begins(box);
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  await box.sessions.close();
  const next = await runningBox(agent, { in: box.folder });
  next.sessions.look();
  const told = (): string[] =>
    next
      .bodies('msg.user', session)
      .filter(({ from }) => from === 'flux')
      .map(({ text }) => text);
  await next.until(() => told().length > 0);
  expect(told()).toEqual([expect.stringContaining('look before you run it again')]);
  expect(told()[0]?.includes('a report in that turn, it was not kept')).toBe(isTold);
});

test('told to go on after a turn that finished, it hears nothing of a report', async () => {
  const box = await runningBox(scriptedAgent(obeys));
  const { session, orderAll } = managedIn(box);
  await orderAll('do it');
  box.command('session.continue', {}, { to: session });
  await box.turns(session, 2);
  const text = box.bodies('msg.user', session).at(-1)?.text;
  expect(text).toContain('The operator wants you to go on.');
  expect(text).not.toContain('it was not kept');
});

test('fluxd ends in the middle of a Stop: it is told by the next one', async () => {
  const agent = scriptedAgent(obeys, { stop: () => never });
  const box = await runningBox(agent);
  const { session, begin, stops, told, reports } = managedIn(box);
  await begin('wait');
  expect(stops.operator()).toBe('started');
  await box.sessions.close();
  expect(reports()).toEqual([]);
  const next = await runningBox(agent, { in: box.folder });
  next.sessions.look();
  await next.turns(session, 1);
  expect(next.bodies('turn.ended', session)).toMatchObject([{ how: 'stopped' }]);
  expect(told(next)).toEqual(['stopped none']);
  expect(next.bodies('report', session)[0]?.status).toBe('Stopped by the operator.');
});

test('its box was away: what it was still to be told is in the report', async () => {
  const world = await awayWorld(scriptedAgent(obeys));
  world.set('ask');
  const builder = managedIn(world.box);
  await builder.begin('wait');
  builder.order('this as well');
  const box = await world.startAgain(awayTimes.day);
  box.sessions.look();
  await box.until(() => box.state(builder.session)?.why === 'away');
  expect(builder.told(box)).toEqual(['away manager']);
  expect(box.bodies('report', builder.session)[0]?.status).toContain('this as well');
});

test('an end that could not be written is told as what came of the turn then, and once', async () => {
  const { around, free } = refusingStore('"failed"');
  const box = await runningBox(scriptedAgent(obeys), { around });
  const { session, order, told } = managedIn(box);
  order('fail');
  await box.until(() => box.troubles.length > 0);
  expect(told()).toEqual([]);
  free();
  box.sessions.look();
  await box.turns(session, 2);
  const hows = box.bodies('turn.ended', session).map(({ how }) => how);
  expect(hows).toEqual(['cut', 'finished']);
  expect(told()).toEqual(['no_report none']);
});
