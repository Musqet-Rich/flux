// @full-writes
import type { Frame } from '@flux/protocol';
import { handshake } from '@flux/protocol';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { DoorWorld } from '../../test/door-world.ts';
import { doorWorld } from '../../test/door-world.ts';
import type { Visitor } from '../../test/hand-room.ts';
import type { Person } from '../../test/people.ts';
import { person, removed } from '../../test/people.ts';
import { NotStoredError } from '../members/not-stored-error.ts';

// Only the seconds of the door are moved by hand. What is sealed and opened takes real time.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

const seconds = (count: number): void => {
  vi.advanceTimersByTime(count * 1000);
};
const live: Frame = { type: 'live', topic: 'weather', data: 1 };
const wait = { type: 'wait' };

const greeted = async (world: DoorWorld, who?: Person): Promise<Visitor> => {
  const app = world.visit(who ?? (await world.member()));
  await app.greet();
  return app;
};

test('who has not shown who it is in 10 seconds is thrown out, whatever it sent', async () => {
  const { visit, member } = await doorWorld();
  const [silent, noisy, answered] = [
    visit(await person()),
    visit(await person()),
    visit(await member()),
  ];
  await answered.call();
  seconds(9);
  await noisy.data(new Uint8Array(50));
  expect([silent, noisy, answered].map((one) => one.isDropped())).toEqual([false, false, false]);
  seconds(1);
  expect([silent, noisy, answered].map((one) => one.isDropped())).toEqual([true, true, true]);
});

test('a member hears something every 25 seconds, and is given up after 75 of silence', async () => {
  const world = await doorWorld();
  const app = await greeted(world);
  const { gone } = await world.served.next();
  seconds(25);
  expect(await app.read()).toEqual(wait);
  seconds(49);
  expect(await app.read()).toEqual(wait);
  // It was heard, so it has 75 more.
  await app.data(await app.seal(wait));
  seconds(74);
  expect(app.isDropped()).toBe(false);
  seconds(1);
  expect(app.isDropped()).toBe(true);
  await gone;
});

test('a clock that is set does not cost anybody its line', async () => {
  const world = await doorWorld();
  const app = await greeted(world);
  vi.setSystemTime(new Date('2050-01-01'));
  seconds(1);
  vi.setSystemTime(0);
  seconds(1);
  expect(app.isDropped()).toBe(false);
});

test('the clocks of a room stop with it', async () => {
  const world = await doorWorld();
  expect(vi.getTimerCount()).toBe(1);
  world.events.over();
  expect(vi.getTimerCount()).toBe(0);
});

test('a relay that makes up guests without end gets no more than 64 in', async () => {
  const { visit, events } = await doorWorld();
  const who = await person();
  const guests = Array.from({ length: 70 }, () => visit(who));
  expect(guests.filter((one) => one.isDropped())).toHaveLength(6);
  expect(guests.slice(0, 64).some((one) => one.isDropped())).toBe(false);
  // Who was thrown out takes no place, though the relay never says that it has left.
  seconds(10);
  const later = Array.from({ length: 64 }, () => visit(who));
  expect(later.some((one) => one.isDropped())).toBe(false);
  for (const { number } of later) events.left(number);
  expect(visit(who).isDropped()).toBe(false);
});

test('a number that joins again is somebody new', async () => {
  const world = await doorWorld();
  const app = await greeted(world);
  const { line, gone } = await world.served.next();
  world.events.joined(app.number);
  await gone;
  line.send(live);
  expect(app.got.size()).toBe(0);
});

test('hellos are answered 32 times a second at most', async () => {
  const { box, visit, member } = await doorWorld();
  const who = await member();
  const { hello } = await handshake.call(who.pair, box.pair.publicKey);
  const guests = Array.from({ length: 33 }, () => visit(who));
  await Promise.all(guests.map((one) => one.data(hello)));
  expect(guests.map((one) => one.isDropped()).filter(Boolean)).toHaveLength(1);
  seconds(1);
  const next = visit(who);
  await next.data(hello);
  expect(next.isDropped()).toBe(false);
});

test('of more than 16 lines of one member the one that was silent longest goes', async () => {
  const world = await doorWorld();
  const who = await world.member();
  const other = await greeted(world);
  const lines = await Promise.all(Array.from({ length: 16 }, () => greeted(world, who)));
  // Until all that they sent is read.
  await Promise.all([other, ...lines].map(() => world.served.next()));
  seconds(5);
  await Promise.all(lines.toSpliced(7, 1).map(async (one) => one.data(await one.seal(wait))));
  const last = await greeted(world, who);
  expect(lines.map((one) => one.isDropped()).indexOf(true)).toBe(7);
  expect([...lines, last, other].filter((one) => one.isDropped())).toHaveLength(1);
});

test('somebody who only plays a member cannot take the place of its lines', async () => {
  const world = await doorWorld();
  const who = await world.member();
  const { hello } = await handshake.call(who.pair, world.box.pair.publicKey);
  const real = await greeted(world, who);
  await Promise.all(Array.from({ length: 20 }, () => world.visit(who).data(hello)));
  expect(real.isDropped()).toBe(false);
});

test('a member that reads too slowly is thrown out at 8 MiB, and what has left does not count', async () => {
  const world = await doorWorld();
  const app = await greeted(world);
  const { line, gone } = await world.served.next();
  const big: Frame = { type: 'live', topic: 'weather', data: 'x'.repeat(1_000_000) };
  const send = async (): Promise<void> => {
    line.send(big);
    await app.got.next();
  };
  for (const _ of Array.from({ length: 20 })) {
    // oxlint-disable-next-line eslint/no-await-in-loop
    await send();
  }
  expect(app.isDropped()).toBe(false);
  world.jam();
  for (const _ of Array.from({ length: 8 })) line.send(big);
  expect(app.isDropped()).toBe(false);
  line.send(big);
  expect(app.isDropped()).toBe(true);
  await gone;
});

test('what waits for a member is counted in bytes, and not in letters', async () => {
  const world = await doorWorld();
  const app = await greeted(world);
  const { line } = await world.served.next();
  world.jam();
  const wide: Frame = { type: 'live', topic: 'weather', data: 'あ'.repeat(333_000) };
  for (const _ of Array.from({ length: 8 })) line.send(wide);
  expect(app.isDropped()).toBe(false);
  line.send(wide);
  expect(app.isDropped()).toBe(true);
});

test('a removal that cannot be stored counts all the same, and the others hear of it', async () => {
  const world = await doorWorld();
  const who = await world.member();
  const [one, two, out] = [await greeted(world), await greeted(world), await greeted(world, who)];
  // Somebody else writes to the file and does not finish.
  const file = new DatabaseSync(world.path);
  file.exec('BEGIN EXCLUSIVE');
  const record = removed(who);
  await one.say({ type: 'members', records: [record] });
  expect(await out.read()).toEqual({ type: 'removed' });
  expect(await two.read()).toMatchObject({ type: 'members', records: [record] });
  expect(one.isDropped()).toBe(false);
  expect(world.warnings).toEqual([expect.stringContaining('What was removed stays out')]);
  file.close();
});

test('any other fault while records are taken ends the line, and who is served is looked at', async () => {
  const world = await doorWorld();
  const who = await world.member();
  const [one, out] = [await greeted(world), await greeted(world, who)];
  world.box.members.take = () => {
    world.box.members.remove(who.id);
    return Promise.reject(new TypeError('a fault'));
  };
  await one.say({ type: 'members', records: ['x'] });
  await one.dropped;
  expect(await out.read()).toEqual({ type: 'removed' });
});

test('that nothing can be stored is said once, until something can be again', async () => {
  const world = await doorWorld();
  const { take } = world.box.members;
  const app = await greeted(world);
  const bring = async (): Promise<void> => {
    await app.data(await app.seal({ type: 'members', records: ['x'] }));
  };
  world.box.members.take = () => Promise.reject(new NotStoredError(true, undefined));
  await bring();
  await bring();
  // Nothing was removed, so nothing is said of it.
  expect(world.warnings).toEqual(['the member list could not be stored: the disk is full.']);
  world.box.members.take = take;
  await bring();
  world.box.members.take = () => Promise.reject(new NotStoredError(true, undefined));
  await bring();
  expect(world.warnings).toHaveLength(2);
});
