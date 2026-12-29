import type { Frame, MemberType } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import type { DoorWorld } from '../../test/door-world.ts';
import { doorWorld } from '../../test/door-world.ts';
import { during } from '../../test/during.ts';
import type { Visitor } from '../../test/hand-room.ts';
import type { Person } from '../../test/people.ts';
import { person } from '../../test/people.ts';
import { queue } from '../../test/queue.ts';
import { whenListIsFull } from '../../test/when-list-is-full.ts';
import type { Outcome, Question } from '../pairing/pairing-screen.ts';

const ask: Frame = { type: 'req', id: '1', method: 'sessions.list', params: {} };

interface Asked {
  who: Person;
  phone: Visitor;
  over: Promise<Outcome>;
  approve: () => Promise<void>;
}

// A stranger that has shown the secret of a link, and waits for the operator.
const asked = async (world: DoorWorld, type: MemberType = 'app'): Promise<Asked> => {
  const questions = queue<Question>();
  const { promise: over, resolve } = Promise.withResolvers<Outcome>();
  const pairing = world.desk.open(type, { ask: questions.put, over: resolve });
  const who = await person();
  const phone = world.visit(who);
  const { frame, digits } = await (await phone.call()).pair({ secret: pairing.secret, as: 'app' });
  await phone.data(frame);
  const question = await questions.next();
  expect(question).toMatchObject({ digits, member: who.id });
  return { who, phone, over, approve: () => pairing.approve(question.id) };
};

test('a stranger that is let in gets the list on its line, and is served on it', async () => {
  const world = await doorWorld();
  const { box, served } = world;
  const { who, phone, over, approve } = await asked(world);
  await approve();
  expect(await over).toEqual({ type: 'joined', id: who.id });
  expect(await phone.read()).toMatchObject({ type: 'members', ...box.members.listFor(who.id) });
  // Its own list comes first, as from any member.
  expect(served.size()).toBe(0);
  await phone.say({ type: 'members', records: [] });
  const { line, frames } = await served.next();
  expect(line).toMatchObject({ id: who.id, type: 'app' });
  await phone.say(ask);
  expect(await frames.next()).toEqual(ask);
  expect(phone.isDropped()).toBe(false);
});

test('a member that is connected hears of the new one at once', async () => {
  const world = await doorWorld();
  const other = world.visit(await world.member());
  await other.greet();
  await world.served.next();
  const { who, approve } = await asked(world);
  await approve();
  expect(JSON.stringify(await other.read())).toContain(who.id);
});

test('a box that is let in as a full one is served as that', async () => {
  const world = await doorWorld();
  const { phone, approve } = await asked(world, 'full');
  await approve();
  await phone.say({ type: 'members', records: [] });
  expect((await world.served.next()).line.type).toBe('full');
});

test('a limited one is a member, and its line closes, as it does for any of them', async () => {
  const world = await doorWorld();
  const { who, phone, over, approve } = await asked(world, 'limited');
  await approve();
  await phone.dropped;
  expect(await over).toEqual({ type: 'joined', id: who.id });
  expect(world.box.members.standing(who.id)).toBe('served');
  // Nothing but the hello, which it has read.
  expect(phone.got.size()).toBe(0);
  expect(world.served.size()).toBe(0);
});

test('what it sent before it was let in is nothing that it asked as a member', async () => {
  const world = await doorWorld();
  const { phone, approve } = await asked(world);
  await phone.say({ type: 'members', records: [] });
  await phone.say(ask);
  await approve();
  expect(await phone.read()).toMatchObject({ type: 'members' });
  expect(world.served.size()).toBe(0);
  await phone.say({ type: 'members', records: [] });
  const { frames } = await world.served.next();
  await phone.say({ ...ask, id: '2' });
  expect(await frames.next()).toMatchObject({ id: '2' });
});

test('if it cannot be stored its line closes, and it gets no list', async () => {
  const world = await doorWorld();
  const { who, phone, over, approve } = await asked(world);
  await whenListIsFull(approve);
  expect(await over).toEqual({ type: 'ended', why: 'not_stored' });
  expect(phone.isDropped()).toBe(true);
  expect(phone.got.size()).toBe(0);
  expect(world.box.members.standing(who.id)).toBe('stranger');
});

test('one that is removed before it has its list gets none, and its line closes', async () => {
  const world = await doorWorld();
  const { who, phone, approve } = await asked(world);
  during('encrypt', () => {
    world.box.members.remove(who.id);
  });
  await approve();
  await phone.dropped;
  expect(phone.got.size()).toBe(0);
  expect(world.served.size()).toBe(0);
});

test('one that is removed after it has its list is not served, and is told why', async () => {
  const world = await doorWorld();
  const { who, phone, approve } = await asked(world);
  await approve();
  expect(await phone.read()).toMatchObject({ type: 'members' });
  world.box.members.remove(who.id);
  await phone.dropped;
  expect(await phone.read()).toEqual({ type: 'removed' });
  await phone.say({ type: 'members', records: [] });
  expect(world.served.size()).toBe(0);
});

test('every other stranger loses its line when one is asked about, and that one when it ends', async () => {
  const world = await doorWorld();
  const pairing = world.desk.open('app', { ask: () => {}, over: () => {} });
  const others = [world.visit(await person()), world.visit(await person())];
  await Promise.all(others.map((one) => one.call()));
  const third = world.visit(await person());
  await third.data((await (await third.call()).pair({ secret: pairing.secret })).frame);
  await Promise.all(others.map((one) => one.dropped));
  expect(third.isDropped()).toBe(false);
  pairing.cancel();
  await third.dropped;
});

test('when a pairing ends nobody who was answered keeps a line', async () => {
  const world = await doorWorld();
  const pairing = world.desk.open('app', { ask: () => {}, over: () => {} });
  const all = [world.visit(await person()), world.visit(await person())];
  await Promise.all(all.map((one) => one.call()));
  pairing.cancel();
  expect(all.map((one) => one.isDropped())).toEqual([true, true]);
});

test('one that has lost its list on the way calls again with the same key, and is a member', async () => {
  const world = await doorWorld();
  const { who, phone, approve } = await asked(world);
  await approve();
  world.events.left(phone.number);
  const again = world.visit(who);
  expect(await again.greet()).toMatchObject({ type: 'members' });
  expect((await world.served.next()).line.id).toBe(who.id);
});

test('one that goes away while the operator compares ends the pairing', async () => {
  const world = await doorWorld();
  const { phone, over } = await asked(world);
  world.events.left(phone.number);
  expect(await over).toEqual({ type: 'ended', why: 'newcomer_left' });
});

test('while the operator compares it keeps its line, and after that it has the time of a member', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const world = await doorWorld();
  const { phone, approve } = await asked(world);
  vi.advanceTimersByTime(300_000);
  expect(phone.isDropped()).toBe(false);
  await approve();
  vi.advanceTimersByTime(74_000);
  expect(phone.isDropped()).toBe(false);
  vi.advanceTimersByTime(1000);
  expect(phone.isDropped()).toBe(true);
  vi.useRealTimers();
});

test('let in while a sign of life is being sealed for it, it can read what comes after', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const world = await doorWorld();
  const { phone, over, approve } = await asked(world);
  during('encrypt', approve);
  vi.advanceTimersByTime(25_000);
  expect(await over).toMatchObject({ type: 'joined' });
  expect(await phone.read()).toEqual({ type: 'wait' });
  expect(await phone.read()).toMatchObject({ type: 'members' });
  vi.useRealTimers();
});

test('strangers use up none of the answers that members get', async () => {
  const world = await doorWorld();
  const strangers = await Promise.all(Array.from({ length: 40 }, () => person()));
  await Promise.all(
    strangers.map(async (one) => {
      const visitor = world.visit(one);
      void visitor.call();
      await visitor.dropped;
    }),
  );
  expect(await world.visit(await world.member()).greet()).toMatchObject({ type: 'members' });
});
