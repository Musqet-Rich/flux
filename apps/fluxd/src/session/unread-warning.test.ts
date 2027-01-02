// @full-writes
import { expect, test } from 'vitest';

import { awayTimes, awayWorld } from '../../test/away-world.ts';
import { ended, handAgent } from '../../test/hand-agent.ts';
import { rounds } from '../../test/rounds.ts';
import { runningBox } from '../../test/running-box.ts';
import {
  begins,
  byItself,
  cutsAt,
  died,
  ends,
  opened,
  out,
  read,
  reporting,
  say,
  warnedWorld,
} from '../../test/warned-world.ts';
import type { AgentEvent, AgentHistory } from '../agent/agent.ts';

// What becomes of the warning of an update that the agent has not read when its turn ends.

test('a Stop before it was read drops it, and nothing is held for it', async () => {
  const hand = handAgent({
    stop: () => {
      for (const { id } of hand.given.slice(1))
        hand.tell({ kind: 'message', id, state: 'dropped' });
      return Promise.resolve();
    },
  });
  const { box, session, tell, waits, warnings } = await warnedWorld({ hand });
  tell(begins('one'));
  waits(cutsAt);
  const turn = await box.running(session);
  box.command('session.stop', { turn }, { to: session });
  await box.turns(session, 1);
  expect(box.queue(session)).toEqual([]);
  expect(warnings().map(({ status }) => status)).toEqual(['given', 'removed']);
  expect(box.bodies('note', session)).toEqual([]);
});

// Its agent had read the first message. Of the warning its history says nothing, or is not sure.
test.each([
  ['its history lacks it', false],
  ['its history says nothing for sure', true],
])('cut unread, it is not given again and leaves nothing unsure: %s', async (_, doubtful) => {
  const known = new Set<string>();
  const { box, session, id, given, gave, tell, waits, warnings, warning } = await warnedWorld({
    history: () => ({ read: known, doubtful }),
  });
  known.add(id);
  tell({ kind: 'text', text: 'I begin.' }, begins('one'));
  waits(cutsAt);
  const unread = warning();
  waits();
  tell(died);
  await gave(3);
  expect(given[2]?.text).toContain('Now carry on where you stopped.');
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'cut', read: [id], unsure: [] }]);
  expect(warnings().at(-1)).toMatchObject({ id: unread, status: 'removed' });
  expect(box.state(session)).toMatchObject({ run: 'working' });
});

test('if its history has it, as that of Pi does, it counts as read and the agent carries on', async () => {
  const known = new Set<string>();
  const { box, session, id, given, gave, tell, waits, warning } = await warnedWorld({
    history: () => ({ read: known, doubtful: false }),
  });
  tell(begins('one'));
  waits(cutsAt);
  for (const one of [id, warning()]) known.add(one);
  tell(died);
  await gave(3);
  expect(given[2]?.text).toContain('Now carry on where you stopped.');
  expect(box.bodies('turn.ended', session)).toMatchObject([{ read: [id, warning()], unsure: [] }]);
});

test('the next fluxd drops one that the last left unread, and has the agent carry on', async () => {
  const { box, session, id, tell, waits, warning } = await warnedWorld();
  tell({ kind: 'text', text: 'I begin.' }, begins('one'));
  waits(cutsAt);
  const unread = warning();
  await box.sessions.close();
  const hand = handAgent();
  const history = (): Promise<AgentHistory> =>
    Promise.resolve({ read: new Set([id]), doubtful: false });
  const next = await runningBox({ ...hand.agent, history }, { in: box.folder, isUpdated: true });
  await hand.gave(1);
  expect(hand.given[0]?.text).toContain('fluxd was updated during this turn');
  expect(next.bodies('turn.ended', session)).toMatchObject([{ read: [id], unsure: [] }]);
  const last = next.bodies('queue', session).findLast((one) => one.id === unread);
  expect(last).toMatchObject({ status: 'removed' });
});

test('if the agent ends between two turns with nothing but that unread, no turn is made up for it', async () => {
  const { box, session, id, given, tell, waits, warnings } = await warnedWorld();
  tell(begins('one'));
  waits(cutsAt);
  tell(ends('one'), ended([id]), died);
  await box.until(() => warnings().at(-1)?.status === 'removed');
  await rounds();
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'finished', read: [id] }]);
  expect(box.state(session)).toMatchObject({ run: 'finished', doing: 'none' });
  // Nothing of it is in the way of the next.
  waits();
  box.send(session, 'next');
  await box.until(() => given.length === 3);
});

test('if the box was long away by then, the person is asked about what waits behind it', async () => {
  const hand = handAgent();
  const wait: { until?: number } = {};
  const { box, set, sleep } = await awayWorld(hand.agent, { cutsAt: () => wait.until });
  set('ask');
  const { session, id } = box.open('hello');
  await hand.gave(1);
  hand.tell(opened, read(id), begins('one'));
  wait.until = cutsAt;
  box.sessions.look();
  expect(hand.given).toHaveLength(2);
  hand.tell(ends('one'), ended([id]));
  await box.turns(session, 1);
  box.send(session, 'next');
  sleep(2 * awayTimes.day);
  await box.until(() => box.state(session)?.run === 'needs_you');
  expect(box.state(session)).toMatchObject({ why: 'away' });
  expect(box.queue(session)).toMatchObject([{ status: 'held' }]);
  expect(hand.given).toHaveLength(2);
});

test('a turn that the agent opens for it is one like any other, and the next is not told again', async () => {
  const { box, session, id, given, tell, waits, warning } = await warnedWorld();
  tell(begins('one'));
  waits(cutsAt);
  tell(ends('one'), ended([id]), opened, read(warning()), ended([warning()]));
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session).map((one) => one.read)).toEqual([[id], [warning()]]);
  tell(byItself, begins('two'));
  expect(given).toHaveLength(2);
});

const carryOn = expect.stringContaining('Now carry on where you stopped.') as string;

test('a turn that ends with it unread has its report at once, and no second one', async () => {
  const { box, session, id, tell } = await reporting();
  tell(ends('one'), say('All is painted.'), ended([id]));
  await box.turns(session, 1);
  const reports = [{ code: 'no_report', status: 'All is painted.' }];
  expect(box.bodies('report', session)).toMatchObject(reports);
  await box.sessions.close();
  const next = await runningBox(handAgent().agent, { in: box.folder, isUpdated: true });
  await next.until(() => next.bodies('queue', session).at(-1)?.status === 'removed');
  expect(next.bodies('report', session)).toMatchObject(reports);
});

// Longer than a session waits before it tries the service again.
const pause = 10 * 60_000;
const afterPause = (): number => pause;

// The service failed in its turn, and the warning is unread.
const cutShort = async (): ReturnType<typeof warnedWorld> => {
  const world = await warnedWorld();
  world.tell(say('I begin.'), begins('one'));
  world.waits(cutsAt);
  world.tell(ends('one'), out([world.id]));
  await world.box.turns(world.session, 1);
  expect(world.box.queue(world.session)).toMatchObject([{ what: 'carry_on', status: 'waiting' }]);
  return world;
};

test('if its process dies before a turn for it, the agent still carries on', async () => {
  const { given, gave, tell, waits, warnings, later, box } = await cutShort();
  waits();
  tell(died);
  await box.until(() => warnings().at(-1)?.status === 'removed');
  later(pause);
  await gave(3);
  expect(given.slice(2)).toMatchObject([{ text: carryOn }]);
});

test('if fluxd ends before a turn for it, the next one has the agent carry on', async () => {
  const { box } = await cutShort();
  await box.sessions.close();
  const hand = handAgent();
  await runningBox(hand.agent, { in: box.folder, isUpdated: true, now: afterPause });
  await hand.gave(1);
  await rounds();
  expect(hand.given).toMatchObject([{ text: carryOn }]);
});

test.each<[string, ...AgentEvent[]]>([
  ['finishes', say('Noted.')],
  ['dies before it did anything', died],
  ['dies at work', begins('two'), died],
])('a turn for it goes before the "carry on", which comes once: it %s', async (_, ...events) => {
  const { box, session, given, gave, tell, waits, warning, later } = await cutShort();
  tell(opened, read(warning()));
  expect(given).toHaveLength(2);
  waits();
  // Nothing comes of the end that is said of one that died.
  tell(...events, ended([warning()]));
  await box.turns(session, 2);
  later(pause);
  await gave(3);
  tell(opened, ended(given.slice(2).map(({ id }) => id)));
  await box.turns(session, 3);
  await rounds();
  expect(given.slice(2)).toMatchObject([{ text: carryOn }]);
  expect(box.queue(session)).toEqual([]);
  expect(box.state(session)).toMatchObject({ run: 'finished' });
});

test('if that turn finishes, the service is back', async () => {
  const { box, session, tell, warning } = await cutShort();
  expect(box.state(session)).toMatchObject({ run: 'waiting_for_account', why: 'service' });
  tell(opened, read(warning()), ended([warning()]));
  await box.turns(session, 2);
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null });
});

test('if the service fails in that turn too, this says nothing new, and it is out since the first', async () => {
  const { box, session, given, gave, tell, warning, later } = await cutShort();
  // Longer than the person is left without a word.
  later(3 * 60 * 60_000);
  tell(opened, read(warning()), out([warning()]));
  await box.turns(session, 2);
  const atRest = box.bodies('session.state', session).filter(({ doing }) => doing === 'none');
  expect(atRest.at(-1)).toMatchObject({ run: 'waiting_for_account', why: 'service' });
  later(pause);
  await gave(3);
  tell(opened, out(given.slice(2).map((one) => one.id)));
  await box.turns(session, 3);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'service' });
});

test('if the agent said that it read it, no history has to say so', async () => {
  const known = new Set<string>();
  const { box, session, id, gave, tell, waits, warning } = await warnedWorld({
    history: () => ({ read: known, doubtful: true }),
  });
  known.add(id);
  tell(begins('one'));
  waits(cutsAt);
  tell(ends('one'), read(warning()));
  waits();
  tell(died);
  await gave(3);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ read: [id, warning()], unsure: [] }]);
});

test('a steer that is unread as well is still what the agent goes on with', async () => {
  const { box, session, id, given, tell, waits, warning } = await warnedWorld();
  tell(begins('one'));
  waits(cutsAt);
  const steer = box.send(session, 'Red.', 'steer');
  expect(given).toHaveLength(3);
  tell(ends('one'), out([id]));
  await box.turns(session, 1);
  expect(box.queue(session)).toEqual([]);
  tell(opened, read(warning()), read(steer), ended([warning(), steer]));
  await box.turns(session, 2);
  expect(given).toHaveLength(3);
  expect(box.state(session)).toMatchObject({ run: 'finished' });
});

test.each<[string, (id: string) => AgentEvent[]]>([
  ['between two turns', () => []],
  ['in the turn for it', (id) => [opened, read(id)]],
])('what the agent had left running, and that ended with it %s, is told', async (_, before) => {
  const { box, session, id, given, gave, tell, waits, warning } = await warnedWorld();
  tell({ kind: 'background', work: [{ id: 'b', description: 'npm run dev' }] }, begins('one'));
  waits(cutsAt);
  tell(ends('one'), ended([id]));
  await box.turns(session, 1);
  waits();
  tell(...before(warning()), died);
  await gave(3);
  expect(given[2]?.text).toContain('has ended with it: npm run dev.');
  // The person reads of it once.
  const notes = box.bodies('note', session).map(({ text }) => text);
  expect(notes.filter((text) => text.includes('npm run dev'))).toHaveLength(1);
});
