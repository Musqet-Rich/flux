// @full-writes
import { expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { handAgent } from '../../test/hand-agent.ts';
import { type PayingBox, payingBox, waits } from '../../test/paying-box.ts';
import { runningBox } from '../../test/running-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import { withHistory } from '../../test/watched-agent.ts';
import type { AgentEvent, TurnEnd } from '../agent/agent.ts';
import type { Script } from '../agent/script.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

// fluxd has the agent carry on by itself after the service or the account ended a turn whose
// message was read (5-accounts, 3.3 and 3.4).

const { subscription, api, key, and, answer, pick, idOf } = signIns;
type RunningBox = PayingBox['box'];
const MINUTE = 60_000;
const WORK = '00000000-0000-4000-8000-000000000001';
const service: TurnEnd = { how: 'out', why: 'service', reason: 'Out of reach.' };
const limit: TurnEnd = { how: 'out', why: 'limit', reason: 'No more.', resetsAt: 60 * MINUTE };
const opened: AgentEvent = { kind: 'turn-opened', by: 'message' };
const stoppedTurn: AgentEvent = { kind: 'turn-ended', how: 'stopped', answered: [], usage: [] };
const out = (answered: readonly string[]): AgentEvent => ({
  kind: 'turn-ended',
  answered,
  usage: [],
  ...service,
});

// Its first turns end like this, and all others well.
const ending = (...ends: TurnEnd[]): { script: Script; given: string[] } => {
  const given: string[] = [];
  const script: Script = (messages) => {
    given.push(...messages.map(({ text }) => text));
    return ends.splice(0, 1).map((as) => ({ do: 'end-turn', as }));
  };
  return { script, given };
};
const later = (box: RunningBox, pass: (time: number) => void, time: number): void => {
  pass(time);
  box.sessions.look();
};
const hows = (box: RunningBox, session: string): unknown[] =>
  box.bodies('turn.ended', session).map(({ how }) => how);

test('the service is tried again every five minutes, with one carry on for each end', async () => {
  const { script, given } = ending(service, service);
  const { box, pass, looks } = await payingBox(subscription, script);
  const { session } = box.open('hello');
  await box.turns(session, 1);
  expect(box.queue(session)).toMatchObject([{ from: 'flux', status: 'waiting' }]);
  expect(box.state(session)).toMatchObject({ run: 'waiting_for_account', why: 'service' });
  // Each session in its own time, up to a minute sooner.
  later(box, pass, 4 * MINUTE - 1);
  expect(looks()).toBe(1);
  later(box, pass, MINUTE + 1);
  await box.turns(session, 2);
  expect(box.queue(session)).toHaveLength(1);
  later(box, pass, 5 * MINUTE);
  await box.turns(session, 3);
  expect(hows(box, session)).toEqual(['out', 'out', 'finished']);
  expect(box.queue(session)).toEqual([]);
  expect(given).toHaveLength(3);
  expect(given[1]).toMatch(/service could not be reached.*look before.*carry on/u);
  expect(box.state(session)?.turn?.openedBy).toBe('carry_on');
});

test('an account that is used up is waited for, and no other is used meanwhile', async () => {
  const { script, given } = ending(limit);
  const { box, pass, finds, starts } = await payingBox(subscription, script);
  const { session } = box.open('hello');
  await box.turns(session, 1);
  finds(api);
  later(box, pass, 5 * MINUTE);
  await waits(box, session, 'other_account');
  finds(subscription);
  later(box, pass, 5 * MINUTE);
  await waits(box, session, 'no_account');
  expect(given).toHaveLength(1);
  later(box, pass, 60 * MINUTE);
  await box.turns(session, 2);
  expect(given[1]).toContain('The account that paid was used up');
  expect(starts).toHaveLength(1);
});

test('after a key that ran out nothing goes before the person has answered again', async () => {
  const { script, given } = ending(limit);
  const { box, pass } = await payingBox(and(key), script);
  const { session } = box.open('hello');
  await waits(box, session, 'sign_in');
  answer(box, session, 'use');
  box.sessions.look();
  await box.turns(session, 1);
  // Also not once it could be used again.
  later(box, pass, 120 * MINUTE);
  await box.sessions.close();
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'sign_in' });
  expect(given).toHaveLength(1);
  const again = await runningBox(scriptedAgent(script, { signIn: () => and(key) }), {
    in: box.folder,
  });
  answer(again, session, 'use');
  again.sessions.look();
  await again.turns(session, 2);
  expect(given).toHaveLength(2);
});

test('it goes on at once under an account that the person picks', async () => {
  const { script } = ending(limit);
  const { box, finds } = await payingBox(subscription, script);
  const { session } = box.open('hello');
  await box.turns(session, 1);
  finds(api);
  pick(box, idOf(api));
  box.sessions.look();
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session)[1]).toMatchObject({ account: idOf(api) });
});

test('a restart neither loses it nor makes a second one', async () => {
  const { script, given } = ending(service);
  const { box } = await payingBox(subscription, script);
  const { session } = box.open('hello');
  await box.turns(session, 1);
  await box.sessions.close();
  let time = 5 * MINUTE;
  const again = await runningBox(scriptedAgent(script, { signIn: () => subscription }), {
    in: box.folder,
    now: () => time,
  });
  again.sessions.look();
  expect(again.queue(session)).toHaveLength(1);
  time += 1000;
  again.sessions.look();
  await again.turns(session, 2);
  expect(given).toHaveLength(2);
  expect(again.queue(session)).toEqual([]);
});

test('whoever writes or taps "Go on" first is not followed by it', async () => {
  const { script, given } = ending(limit, limit);
  const { box, pass } = await payingBox(subscription, script);
  const { session } = box.open('hello');
  await box.turns(session, 1);
  const second = box.send(session, 'something else');
  const third = box.send(session, 'and this', 'steer');
  expect(box.queue(session)).toHaveLength(2);
  // Its text does not stay in the queue's entries.
  const takenOut = box.bodies('queue', session).filter(({ status }) => status === 'removed');
  expect(takenOut).toMatchObject([{ from: 'flux', message: null }]);
  // The work that was cut is not left out without a word, and that is said once.
  const notes = box.bodies('note', session).map(({ text }) => text);
  expect(notes.filter((text) => text.includes('in place of "carry on"'))).toHaveLength(1);
  expect(box.queue(session).map(({ id }) => id)).toEqual(expect.arrayContaining([second, third]));
  box.command('queue.remove', { message: third }, { to: session });
  later(box, pass, 60 * MINUTE);
  await box.turns(session, 2);
  expect(given).toEqual(['hello', 'something else']);
  // The account is out again, and picking it is a wish to try it now.
  pick(box, idOf(subscription));
  box.command('session.continue', {}, { to: session });
  await box.turns(session, 3);
  expect(box.queue(session)).toEqual([]);
  expect(given).toHaveLength(3);
});

test('with something else in the queue there is none', async () => {
  const hand = handAgent();
  const box = await runningBox(hand.agent);
  const { session, id } = box.open('hello');
  await hand.gave(1);
  const second = box.send(session, 'second');
  hand.tell(opened, out([id]));
  expect(box.queue(session)).toMatchObject([{ id: second }]);
  const notes = box.bodies('note', session).map(({ text }) => text);
  expect(notes).toContainEqual(expect.stringContaining('What waits here goes next'));
});

test('with a message that the agent still holds there is none', async () => {
  const hand = handAgent();
  const box = await runningBox(hand.agent);
  const { session } = box.open('hello');
  await hand.gave(1);
  hand.tell(opened, out([]));
  expect(hows(box, session)).toEqual(['out']);
  expect(box.queue(session)).toEqual([]);
});

test.each([
  ['the service', service, 'service'],
  ['the account', limit, 'no_account'],
])('there is one once the agent says too late that it had read it: %s', async (_, end, why) => {
  const hand = handAgent();
  const box = await runningBox(hand.agent);
  const { session, id } = box.open('hello');
  await hand.gave(1);
  hand.tell(opened, { kind: 'message', id, state: 'read' });
  const steers = [box.send(session, 'a', 'steer'), box.send(session, 'b', 'steer')];
  await hand.gave(3);
  hand.tell({ kind: 'turn-ended', answered: [id], usage: [], ...end });
  expect(box.queue(session)).toEqual([]);
  hand.tell(...steers.map((one): AgentEvent => ({ kind: 'message', id: one, state: 'read' })));
  expect(box.state(session)).toMatchObject({ run: 'waiting_for_account', why });
  expect(box.queue(session)).toMatchObject([{ from: 'flux', status: 'waiting' }]);
});

test.each([
  ['while the turn runs', []],
  ['while a turn of the agent runs, with one waiting', [{ kind: 'turn-opened', by: 'agent' }]],
] as [string, AgentEvent[]][])('a stop leaves none, and says so: %s', async (_, more) => {
  const stopped = Promise.withResolvers<void>();
  const hand = handAgent({ stop: () => stopped.promise });
  const box = await runningBox(hand.agent);
  const { session, id } = box.open('hello');
  await hand.gave(1);
  hand.tell(opened, ...more.flatMap((event) => [out([id]), event]));
  const turn = await box.running(session);
  box.command('session.stop', { turn }, { to: session });
  expect(box.queue(session)).toEqual([]);
  const said = box.bodies('note', session).filter(({ text }) => text.startsWith('After your Stop'));
  expect(said).toHaveLength(more.length);
  hand.tell(out([id]));
  stopped.resolve();
  expect(box.state(session)?.doing).toBe('none');
  expect(box.queue(session)).toEqual([]);
});

test.each([
  [
    'gives it back',
    (id: string): AgentEvent[] => [{ kind: 'message', id, state: 'dropped' }, stoppedTurn],
  ],
  ['dies', (): AgentEvent[] => [{ kind: 'exited', how: 'died', reason: 'It broke.' }]],
])('one stopped before it was read does not come back: the agent %s', async (_, says) => {
  let time = 1000;
  const hand = handAgent({ stop: () => Promise.resolve() });
  const nothingRead = { read: new Set<string>(), doubtful: false };
  const agent = withHistory(hand.agent, () => Promise.resolve(nothingRead));
  const box = await runningBox(agent, { now: () => time });
  const { session, id } = box.open('hello');
  await hand.gave(1);
  hand.tell(opened, out([id]));
  time += 5 * MINUTE;
  box.sessions.look();
  await hand.gave(2);
  const turn = await box.running(session);
  box.command('session.stop', { turn }, { to: session });
  hand.tell(...says(String(hand.given[1]?.id)));
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session)[1]).toMatchObject({ how: 'stopped', read: [] });
  expect(box.queue(session)).toEqual([]);
  expect(hand.given[1]?.text).toContain('This is from Flux.');
  const notes = box.bodies('note', session).map(({ text }) => text);
  expect(notes).toContainEqual(
    expect.stringMatching(/not told this any more.*could not be reached/u),
  );
});

test('what still runs in the background is not said to have ended', async () => {
  const steps = byText({
    hello: [
      { do: 'background', id: WORK, until: Promise.withResolvers<void>().promise, reply: [] },
      { do: 'end-turn', as: service },
    ],
  });
  const { box } = await payingBox(subscription, steps);
  const { session } = box.open('hello');
  await box.turns(session, 1);
  expect(box.state(session)?.background).toHaveLength(1);
  const [item] = box.queue(session);
  expect(item?.message?.text).toContain('The service could not be reached');
  expect(item?.message?.text).not.toContain('has ended with it');
});

test('one from after a crash stays when the person writes', async () => {
  const go = Promise.withResolvers<void>();
  const { box, finds } = await payingBox(
    subscription,
    byText({ hello: [{ do: 'wait', until: go.promise }, { do: 'crash' }] }),
  );
  const { session } = box.open('hello');
  await box.running(session);
  finds(api);
  go.resolve();
  await waits(box, session, 'other_account');
  const second = box.send(session, 'second');
  expect(box.queue(session)).toMatchObject([{ from: 'flux' }, { id: second }]);
});

test('an agent that dies while one waits is told once, and what happened last', async () => {
  const hand = handAgent();
  const box = await runningBox(hand.agent);
  const { session, id } = box.open('hello');
  await hand.gave(1);
  const own: AgentEvent = { kind: 'turn-opened', by: 'agent' };
  hand.tell(opened, out([id]), own, { kind: 'exited', how: 'died', reason: 'It broke.' });
  await hand.gave(2);
  expect(hand.given[1]?.text).toContain('It broke.');
  expect(box.queue(session)).toEqual([]);
});
