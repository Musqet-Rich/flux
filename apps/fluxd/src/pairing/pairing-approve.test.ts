import { keyPair, memberId } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { World } from '../../test/pairing-world.ts';
import { pairingWorld } from '../../test/pairing-world.ts';
import { person, removed } from '../../test/people.ts';
import { during } from '../../test/during.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { whenListIsFull } from '../../test/when-list-is-full.ts';
import { openBox } from '../open-box.ts';

let world: World;
let folder = '';
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  folder = await tempFolder();
  world = await pairingWorld(folder);
});
afterEach(() => {
  world.box.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const ended = (why: string): unknown => ({ type: 'ended', why });

test('approved is approved: a line that closes then finds a member at the next call', async () => {
  const { pairing, secret, questions, over } = world.open();
  const phone = await world.call();
  await phone.prove({ secret });
  const question = await questions.next();
  const approving = pairing.approve(question);
  phone.at.gone();
  pairing.cancel();
  await approving;
  expect(await over).toEqual({ type: 'joined', id: question.id });
  expect(world.joined).toEqual([]);
  expect(world.events).toContain('told 1');
  world.box.close();
  const later = await openBox(folder);
  expect(later.members.standing(question.id)).toBe('served');
  later.close();
});

test('one that leaves while the list is made ready is sent nothing, and nobody takes over', async () => {
  const { pairing, secret, questions, over } = world.open();
  const phone = await world.call();
  await phone.prove({ secret });
  const question = await questions.next();
  during('encrypt', () => {
    phone.at.gone();
  });
  await pairing.approve(question);
  expect(await over).toEqual({ type: 'joined', id: question.id });
  expect(phone.got.all).toHaveLength(1);
  expect(world.joined).toEqual([]);
});

test('one that only a member in dispute calls removed is not let in', async () => {
  const { pairing, secret, questions, over } = world.open();
  const phone = await world.call();
  await phone.prove({ secret });
  const question = await questions.next();
  const [one, other] = [await person(), await person()];
  await world.box.members.add({ key: one.key, type: 'full' });
  await world.box.members.add({ key: other.key, type: 'full' });
  await world.box.members.take([
    { from: one.id, texts: [removed(other), removed(question)] },
    { from: other.id, texts: [removed(one)] },
  ]);
  await pairing.approve(question);
  expect(await over).toEqual(ended('removed'));
  expect(world.joined).toEqual([]);
});

test('approved twice it is let in once', async () => {
  const { pairing, secret, questions } = world.open();
  const phone = await world.call();
  await phone.prove({ secret });
  const question = await questions.next();
  await Promise.all([pairing.approve(question), pairing.approve(question)]);
  expect(world.joined).toHaveLength(1);
  expect(world.events.filter((event) => event === 'told 1')).toHaveLength(1);
});

test('on a full disk nobody is let in, and the operator is told why', async () => {
  const { pairing, secret, questions, over } = world.open();
  const phone = await world.call();
  await phone.prove({ secret });
  const question = await questions.next();
  await whenListIsFull(() => pairing.approve(question));
  expect(await over).toEqual(ended('not_stored'));
  expect(phone.isClosed()).toBe(true);
  expect(phone.got.all).toHaveLength(1);
  expect(world.box.members.standing(question.id)).toBe('stranger');
  expect(world.events).not.toContain('told 1');
});

test('one that was removed while it waited stays out', async () => {
  const { pairing, secret, questions, over } = world.open();
  const phone = await world.call();
  await phone.prove({ secret });
  const question = await questions.next();
  const { publicKey } = await keyPair.make();
  await world.box.members.add({ key: publicKey, type: 'full' });
  const from = await memberId.of(publicKey);
  await world.box.members.take([{ from, texts: [removed(question)] }]);
  await pairing.approve(question);
  expect(await over).toEqual(ended('removed'));
  expect(phone.isClosed()).toBe(true);
  expect(world.joined).toEqual([]);
});

test('one that came in meanwhile as something else is not made what the link says', async () => {
  const { pairing, secret, questions, over } = world.open('full');
  const phone = await world.call();
  await phone.prove({ secret });
  const question = await questions.next();
  await world.box.members.add({ key: phone.pair.publicKey, type: 'limited' });
  await pairing.approve(question);
  expect(await over).toEqual(ended('other_type'));
  expect(phone.isClosed()).toBe(true);
  expect(world.box.members.all().at(-1)?.type).toBe('limited');
});

test.each([
  ['app', { as: 'app' }, false],
  ['app', { as: 'box' }, true],
  ['full', { as: 'box' }, false],
  ['limited', { as: 'box' }, false],
  ['full', { as: 'app' }, true],
  ['limited', { as: 'app' }, true],
  ['full', {}, false],
  ['app', {}, false],
] as const)('a link for %s, opened by %j: warn is %s', async (type, sort, isOdd) => {
  const { pairing, secret, questions } = world.open(type);
  const phone = await world.call();
  await phone.prove({ secret, name: 'a\nb‮', ...sort });
  const question = await questions.next();
  expect(question).toMatchObject({ type, isOdd, name: 'a b' });
  expect(Object.isFrozen(question)).toBe(true);
  await pairing.approve(question);
  expect(world.box.members.all().at(-1)).toMatchObject({ type, name: 'a\nb‮' });
});
