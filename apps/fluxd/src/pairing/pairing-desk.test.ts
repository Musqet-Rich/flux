import { afterEach, beforeEach, expect, test } from 'vitest';

import type { World } from '../../test/pairing-world.ts';
import { pairingWorld } from '../../test/pairing-world.ts';
import { person } from '../../test/people.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { pairingDesk } from './pairing-desk.ts';
import { PairingRefusedError } from './pairing-refused-error.ts';

let world: World;
beforeEach(async () => {
  world = await pairingWorld(await tempFolder());
});
afterEach(() => {
  world.box.close();
});

test('one pairing at a time, and each with a secret of its own', () => {
  const first = world.open();
  expect(() => world.open()).toThrow(PairingRefusedError);
  expect(() => world.open()).toThrow('already open');
  first.pairing.cancel();
  const second = world.open();
  expect(second.secret).not.toBe(first.secret);
  // The first has no say in it.
  first.pairing.cancel();
  expect(second.pairing.isOver).toBe(false);
  second.pairing.cancel();
});

test('the link of an earlier pairing is a wrong try at the next', async () => {
  const first = world.open();
  first.pairing.cancel();
  const { pairing, questions } = world.open();
  const phone = await world.call();
  await phone.prove({ secret: first.secret });
  await phone.closed;
  expect(questions.all).toEqual([]);
  pairing.cancel();
});

test('a limited box adds nobody', async () => {
  const { members, pair } = world.box;
  const limited = await person();
  await members.add({ key: limited.key, type: 'limited' });
  const screen = { ask: () => {}, over: () => {} };
  const options = { own: pair, members, tell: () => {}, joined: () => {} };
  expect(() => pairingDesk(limited.id, options).open('app', screen)).toThrow('only a full box');
});
