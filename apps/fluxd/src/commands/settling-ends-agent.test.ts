import { expect, test } from 'vitest';

import { lastDone } from '../../test/read-world.ts';
import { type SettledWorld, settledWorld } from '../../test/settled-world.ts';

// Settling by hand ends the agent of a session, with what it had left running (4-session-life, 2.3).

// How many agents run, and how much they have left running.
const now = ({ box, session, running }: SettledWorld): unknown => ({
  agents: running(),
  left: (box.state(session)?.background ?? []).length,
});
const isGone = { agents: 0, left: 0 };
const isThere = { agents: 1, left: 1 };

test('its agent ends, with all that it had left running, once, and nobody is said to have stopped it', async () => {
  const world = await settledWorld();
  const { box, session, place, look, ended } = world;
  await look();
  expect(now(world)).toEqual(isThere);
  const before = ended.length;
  place('settled');
  await look();
  expect(now(world)).toEqual(isGone);
  expect(lastDone(box, session)).toBeUndefined();
  expect(box.bodies('turn.ended', session).map(({ how }) => how)).toEqual(['finished']);
  const { length } = box.bodies('note', session);
  await look();
  place('settled');
  await look();
  expect(ended).toHaveLength(before + 1);
  expect(box.bodies('note', session)).toHaveLength(length);
});

test('a new message begins with a new agent, that stays', async () => {
  const world = await settledWorld();
  const { box, session, place, look, running } = world;
  place('settled');
  await look();
  box.send(session, 'more');
  await box.turns(session, 2);
  await look();
  expect(running()).toBe(1);
});

test('one that has left nothing running ends too', async () => {
  const world = await settledWorld('plain');
  expect(world.running()).toBe(1);
  world.place('settled');
  await world.look();
  expect(world.running()).toBe(0);
});

test('a turn that runs goes on to its end, and only then it takes effect', async () => {
  const world = await settledWorld();
  const { box, session, place, look, endWork } = world;
  box.send(session, 'work');
  await box.running(session);
  place('settled');
  await look();
  expect(now(world)).toEqual(isThere);
  expect(box.state(session)?.doing).toBe('turn');
  endWork();
  await box.turns(session, 2);
  await look();
  expect(now(world)).toEqual(isGone);
  expect(box.bodies('turn.ended', session).map(({ how }) => how)).toEqual(['finished', 'finished']);
});

test('a message that comes with it wins', async () => {
  const world = await settledWorld();
  const { box, session, place, look } = world;
  place('settled');
  box.send(session, 'work');
  await look();
  expect(now(world)).toEqual(isThere);
  expect(box.state(session)?.doing).toBe('turn');
});

test('brought back before that, or snoozed, it keeps its agent', async () => {
  const world = await settledWorld();
  world.place('settled');
  world.place('normal');
  await world.look();
  expect(now(world)).toEqual(isThere);
  world.place('snoozed');
  await world.look();
  expect(now(world)).toEqual(isThere);
});

test('one that ended with a question ends as well, as whoever settles it has seen that', async () => {
  const world = await settledWorld('ask');
  const { box, session, place, look, running } = world;
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'question' });
  place('settled');
  await look();
  expect(running()).toBe(0);
});

test('one that asks something only after it was settled keeps its agent', async () => {
  const world = await settledWorld();
  const { box, session, place, look, running, endWork, pass } = world;
  box.send(session, 'work, then ask');
  await box.running(session);
  place('settled');
  pass(1000);
  endWork();
  await box.turns(session, 2);
  await look();
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'question' });
  expect(running()).toBe(1);
});

test('what is held stays held', async () => {
  const world = await settledWorld();
  const { box, session, place, look, hold } = world;
  hold('later');
  place('settled');
  await look();
  expect(world.running()).toBe(0);
  expect(box.queue(session)).toMatchObject([{ id: 'later', status: 'held' }]);
});

test('the Director stays, though it was settled before it became that', async () => {
  const world = await settledWorld();
  world.box.store.append([{ kind: 'setting', body: { name: 'director', value: world.session } }]);
  world.place('settled');
  await world.look();
  expect(now(world)).toEqual(isThere);
});

test('killed right after the mark, the next fluxd ends what was left', async () => {
  const world = await settledWorld();
  const { box, session, place, ended, again } = world;
  place('settled');
  await box.sessions.close();
  const before = ended.length;
  const next = await again();
  await next.until(() => next.state(session)?.background === null);
  expect(ended.slice(before)).toEqual([session]);
  expect(next.bodies('turn.ended', session)).toHaveLength(1);
  expect(box.troubles).toEqual([]);
});
