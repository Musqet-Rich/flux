// @full-writes
import type { SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { type TeamThatRings, teamThatRings } from '../../test/team-that-rings.ts';

// The ring for a manager that gets nothing (6-director, 3.5).

interface World extends TeamThatRings {
  readonly boss: string;
  readonly lead: string;
  readonly report: string;
}

// A Lead asks a Director that stands so. What that one rings for by itself is over.
const asked = async (state: Partial<SessionState>): Promise<World> => {
  const world = await teamThatRings();
  const boss = world.open('director');
  world.direct(boss);
  const lead = world.open('Mend the gate', 'director');
  world.state(boss, { ...state, since: world.now() - 3_600_000 });
  await world.round();
  return { ...world, boss, lead, report: world.asks(lead) };
};

const ring = (how: string): string =>
  `Mend the gate: It needs an answer, and the Director is ${how}.`;

test.each<[Partial<SessionState>, string]>([
  [{ run: 'waiting_for_account' }, 'waiting for an account'],
  [{ run: 'needs_you', why: 'context_full' }, 'waiting for you'],
  [{ run: 'finished' }, 'not answering'],
])('a Director that stands as %j rings once after 30 minutes', async (state, how) => {
  const world = await asked(state);
  world.waits([world.boss], 29);
  await world.round();
  expect(world.shown()).toEqual([]);
  world.waits([world.boss], 2);
  await world.round();
  await world.round();
  expect(world.shown()).toEqual([ring(how)]);
  world.asks(world.lead);
  world.waits([world.boss], 120);
  await world.round();
  await world.round();
  expect(world.shown()).toHaveLength(1);
});

test('a turn of 2 hours rings, with the report as the tag and its session to open', async () => {
  const turn = { id: 'long', openedBy: 'message' } as const;
  const world = await asked({ run: 'working', doing: 'turn', turn });
  const phone = await world.phone();
  world.waits([world.boss], 119);
  await world.round();
  world.waits([world.boss], 2);
  await world.round();
  await world.round();
  expect(world.got(phone)).toEqual([
    {
      title: 'Mend the gate',
      text: 'It needs an answer, and the Director is in a long turn.',
      tag: world.report,
      session: world.lead,
    },
  ]);
});

test('it rings again once the Director was given something and is stuck anew', async () => {
  const world = await asked({ run: 'waiting_for_account' });
  world.waits([world.boss]);
  await world.round();
  await world.round();
  world.give(world.boss, [world.report]);
  world.waits([world.boss]);
  await world.round();
  expect(world.shown()).toHaveLength(1);
  world.asks(world.lead);
  world.waits([world.boss]);
  await world.round();
  await world.round();
  expect(world.shown()).toHaveLength(2);
});

test('nothing if the operator stopped it', async () => {
  const world = await asked({ run: 'finished' });
  world.stop(world.boss);
  world.waits([world.boss], 300);
  await world.round();
  await world.round();
  expect(world.shown()).toEqual([]);
});

test('quiet hours hold it, and what is answered by then is not told', async () => {
  const world = await asked({ run: 'waiting_for_account' });
  const mute = (): void => {
    world.set({ 'needs-you': true, 'muted-until': world.now() + 3 * 3_600_000 });
  };
  mute();
  world.waits([world.boss]);
  await world.round();
  await world.round();
  expect(world.shown()).toEqual([]);
  world.set({ 'muted-until': null });
  await world.round();
  await world.round();
  expect(world.shown()).toEqual([ring('waiting for an account')]);
  world.give(world.boss, [world.report]);
  const next = world.asks(world.lead);
  mute();
  world.waits([world.boss]);
  await world.round();
  world.give(world.boss, [next]);
  world.set({ 'muted-until': null });
  await world.round();
  await world.round();
  expect(world.shown()).toHaveLength(1);
});

test('nothing if "needs you" is switched off', async () => {
  const world = await asked({ run: 'waiting_for_account' });
  world.set({ 'needs-you': false, idle: true });
  world.waits([world.boss]);
  await world.round();
  await world.round();
  expect(world.shown()).toEqual([]);
});

test('a restart does not ring twice, and one held over it still rings', async () => {
  const world = await asked({ run: 'waiting_for_account' });
  world.waits([world.boss]);
  await world.round();
  await world.round();
  await world.restart();
  world.waits([world.boss], 90);
  await world.round();
  await world.round();
  expect(world.shown()).toHaveLength(1);
  world.give(world.boss, [world.report]);
  world.asks(world.lead);
  world.waits([world.boss]);
  world.set({ 'needs-you': true, 'muted-until': world.now() + 60 * 60_000 });
  await world.round();
  await world.restart();
  await world.round();
  world.waits([world.boss], 90);
  await world.round();
  await world.round();
  expect(world.shown()).toHaveLength(2);
});

test('without a Director it rings for a Lead that gets nothing', async () => {
  const world = await teamThatRings();
  const lead = world.open('the lead', 'director');
  const builder = world.open('Paint the gate', lead);
  world.state(lead, { run: 'waiting_for_account' });
  world.asks(builder);
  world.waits([lead]);
  await world.round();
  await world.round();
  expect(world.shown()).toEqual([
    'Paint the gate: It needs an answer, and its Lead is waiting for an account.',
  ]);
});

test('with a Director that can be woken, a Lead that gets nothing rings nobody', async () => {
  const world = await teamThatRings();
  const boss = world.open('director');
  world.direct(boss);
  const lead = world.open('the lead', 'director');
  world.state(lead, { run: 'waiting_for_account' });
  world.asks(world.open('builder', lead));
  world.waits([boss, lead], 45);
  await world.round();
  await world.round();
  expect(world.shown()).toEqual([]);
  // It was not told of it either, for as long again.
  world.waits([boss, lead], 20);
  await world.round();
  await world.round();
  expect(world.shown()).toEqual([
    'the lead: It needs an answer, and the Director is not answering.',
  ]);
});

test('a try that a restart cut off is made once more, with the same tag', async () => {
  const world = await asked({ run: 'waiting_for_account' });
  const phone = await world.phone();
  world.waits([world.boss]);
  world.answer({ came: 'unreached' });
  await world.round();
  await world.round();
  await world.restart();
  world.answer({ came: 'sent' });
  await world.round();
  world.waits([world.boss]);
  await world.round();
  await world.round();
  await world.round();
  const tags = world.got(phone).map(({ tag }) => tag);
  expect(tags.length).toBeGreaterThan(1);
  expect(new Set(tags)).toEqual(new Set([world.report]));
  const { length } = tags;
  world.waits([world.boss], 90);
  await world.round();
  await world.round();
  expect(world.got(phone)).toHaveLength(length);
});

test('a Director that rang for a trouble of the box does not ring again for what waits', async () => {
  const world = await teamThatRings();
  const boss = world.open('director');
  world.direct(boss);
  world.state(boss, { run: 'needs_you', why: 'no_agent' });
  await world.round();
  await world.round();
  world.asks(world.open('lead', 'director'));
  world.waits([boss], 90);
  await world.round();
  await world.round();
  expect(world.shown()).toEqual(['director: Its agent was not found on its box.']);
});

test('a turn that changes nothing gives it 30 minutes more, and then it rings again', async () => {
  const full = { run: 'needs_you', why: 'context_full' } as const;
  const world = await asked(full);
  const { boss } = world;
  world.waits([boss]);
  await world.round();
  await world.round();
  expect(world.shown()).toHaveLength(1);
  // The operator writes to it.
  world.give(boss, []);
  world.state(boss, { run: 'working', doing: 'turn', turn: { id: 'theirs', openedBy: 'message' } });
  world.waits([boss], 1);
  world.state(boss, { ...full, since: world.now() - 3_600_000 });
  world.waits([boss], 25);
  await world.round();
  await world.round();
  expect(world.shown()).toHaveLength(1);
  world.waits([boss], 6);
  await world.round();
  await world.round();
  expect(world.shown()).toEqual([ring('waiting for you'), ring('waiting for you')]);
});

test('a Lead that a Director stopped which is gone by now rings, as nobody else has it go on', async () => {
  const world = await teamThatRings();
  const [boss, lead] = [world.open('director'), world.open('the lead', 'director')];
  const stop = { id: crypto.randomUUID(), to: lead, name: 'session.stop', args: { turn: 'a' } };
  const who = { by: `session:${boss}`, term: 1, until: world.now() + 60_000 };
  world.at().store.append([{ kind: 'command', body: { ...stop, ...who } }]);
  world.state(lead, {});
  world.asks(world.open('Paint the gate', lead));
  world.waits([lead]);
  await world.round();
  await world.round();
  expect(world.shown()).toEqual(['Paint the gate: It needs an answer, and its Lead is stopped.']);
});

const onlyToKnow = { from: 'operator', mode: 'queue', onlyToKnow: true } as const;
const ofAnUpdate = { from: 'flux', what: 'update', mode: 'steer' } as const;

test.each([
  ['what it was only to know', onlyToKnow],
  ['that an update is coming', ofAnUpdate],
])('%s is nothing given, and no reason to ring again', async (_, how) => {
  const world = await asked({ run: 'waiting_for_account' });
  const { boss } = world;
  world.waits([boss]);
  await world.round();
  await world.round();
  const body = {
    id: crypto.randomUUID(),
    ...how,
    status: 'given',
    message: { text: 'So' },
  } as const;
  world.at().store.append([{ kind: 'queue', session: boss, term: 1, body }]);
  world.waits([boss]);
  await world.round();
  await world.round();
  expect(world.shown()).toHaveLength(1);
});
