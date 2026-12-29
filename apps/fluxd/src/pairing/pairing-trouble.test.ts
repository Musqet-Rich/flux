import type { Caller } from '@flux/protocol';
import { handshake, keyPair } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { during } from '../../test/during.ts';
import type { World } from '../../test/pairing-world.ts';
import { pairingWorld } from '../../test/pairing-world.ts';
import { phone } from '../../test/phone.ts';
import { queue } from '../../test/queue.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import type { PairingOptions } from './pairing.ts';
import type { PairingDesk } from './pairing-desk.ts';
import { pairingDesk } from './pairing-desk.ts';
import type { Outcome, Question } from './pairing-screen.ts';

// What goes wrong around a pairing: with a line, with whoever is told, and when the box stops.

let world: World;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  world = await pairingWorld(await tempFolder());
});
afterEach(() => {
  world.box.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const deskWith = (more: Partial<PairingOptions>): PairingDesk => {
  const { id, pair, members } = world.box;
  return pairingDesk(id, { own: pair, members, tell: () => {}, ...more });
};
const fail = (): never => {
  throw new TypeError('the socket is gone');
};

test.each(['tell', 'joined'] as const)('it ends as joined also if `%s` throws', async (name) => {
  const calls = { tell: (): void => {}, joined: (): void => {}, [name]: fail };
  const desk = deskWith({ tell: calls.tell });
  const questions = queue<Question>();
  const over = vi.fn<(outcome: Outcome) => void>();
  const pairing = desk.open('app', { ask: questions.put, over });
  const one = await phone({ box: world.box, desk, events: [], joined: calls.joined });
  await one.prove({ secret: pairing.secret });
  const { id, member } = await questions.next();
  await expect(pairing.approve(id)).rejects.toThrow('the socket is gone');
  expect(over).toHaveBeenCalledExactlyOnceWith({ type: 'joined', id: member });
  expect(world.box.members.standing(member)).toBe('served');
  // It comes back as a member.
  expect(one.isClosed()).toBe(true);
  desk.open('app', { ask: () => {}, over: () => {} }).cancel();
});

const callerAt = async (own: string): Promise<Caller> => {
  const calling = await handshake.call(await keyPair.make(), own);
  const caller = await handshake.receive(calling.hello);
  if (caller.type !== 'caller') throw new TypeError('no caller');
  return caller;
};

test('a line that breaks as the box answers is closed, and pairing goes on', async () => {
  const desk = deskWith({});
  const pairing = desk.open('app', { ask: () => {}, over: () => {} });
  const closed = Promise.withResolvers<void>();
  desk.take(await callerAt(world.box.pair.publicKey), {
    send: fail,
    close: closed.resolve,
    joined: fail,
  });
  await closed.promise;
  expect(pairing.isOver).toBe(false);
  pairing.cancel();
});

test('nothing is sent on a line that closes while the sign of life is sealed', async () => {
  const { secret, questions, over } = world.open();
  const one = await world.call();
  await one.prove({ secret });
  await questions.next();
  const sealed = Promise.withResolvers<void>();
  during('encrypt', () => {
    sealed.resolve();
  });
  vi.advanceTimersByTime(25_000);
  await sealed.promise;
  one.at.gone();
  await over;
  // Long enough for that frame to be ready.
  await crypto.subtle.digest('SHA-256', new Uint8Array(1));
  await callerAt(world.box.pair.publicKey);
  expect(one.got.all).toHaveLength(1);
});

test('a desk that closes ends the pairing, and opens and takes nothing more', async () => {
  const { over } = world.open();
  const one = await world.call();
  await one.finish();
  world.desk.close();
  expect(await over).toEqual({ type: 'ended', why: 'cancelled' });
  expect(one.isClosed()).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
  expect(() => world.open()).toThrow('is stopping');
  expect((await world.call()).got.all).toEqual([]);
});
