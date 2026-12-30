// @full-writes
import { keyPair, memberId } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { World } from '../../test/pairing-world.ts';
import { pairingWorld } from '../../test/pairing-world.ts';
import { person, removed } from '../../test/people.ts';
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
  const approving = pairing.approve(question.id);
  phone.at.gone();
  pairing.cancel();
  await approving;
  expect(await over).toEqual({ type: 'joined', id: question.member });
  expect(world.joined).toEqual([]);
  expect(world.events).toContain('told 1');
  world.box.close();
  const later = await openBox(folder);
  expect(later.members.standing(question.member)).toBe('served');
  later.close();
});

// Does this at the moment that the newcomer is stored.
const onceStored = (act: () => void | Promise<void>): void => {
  const { members } = world.box;
  const add = members.add.bind(members);
  vi.spyOn(members, 'add').mockImplementationOnce(async (member) => {
    const news = await add(member);
    await act();
    return news;
  });
};

test('one that leaves just as it is stored is a member, and nobody takes over its line', async () => {
  const { pairing, secret, questions, over } = world.open();
  const phone = await world.call();
  await phone.prove({ secret });
  const question = await questions.next();
  onceStored(phone.at.gone);
  await pairing.approve(question.id);
  expect(await over).toEqual({ type: 'joined', id: question.member });
  expect(world.joined).toEqual([]);
});

// Two that say of each other that they were removed, and one of them of a third.
const dispute = async (about: string): Promise<void> => {
  const { members } = world.box;
  const [one, other] = [await person(), await person()];
  await members.add({ key: one.key, type: 'full' });
  await members.add({ key: other.key, type: 'full' });
  await members.take([
    { from: one.id, texts: [removed(other), removed({ id: about })] },
    { from: other.id, texts: [removed(one)] },
  ]);
};

test('one that only a member in dispute calls removed is not stored, nor let in', async () => {
  const { pairing, secret, questions, over } = world.open();
  const phone = await world.call();
  await phone.prove({ secret });
  const question = await questions.next();
  await dispute(question.member);
  await pairing.approve(question.id);
  expect(await over).toEqual(ended('in_dispute'));
  expect(world.box.members.standing(question.member)).toBe('stranger');
  expect(world.joined).toEqual([]);
});

test('one that is removed just as it is stored did not join', async () => {
  const { pairing, secret, questions, over } = world.open();
  const phone = await world.call();
  await phone.prove({ secret });
  const question = await questions.next();
  onceStored(() => {
    world.box.members.remove(question.member);
  });
  await pairing.approve(question.id);
  expect(await over).toEqual(ended('removed'));
  expect(phone.isClosed()).toBe(true);
  expect(phone.got.all).toHaveLength(1);
  expect(world.joined).toEqual([]);
});

test('one that comes into dispute at that moment did not join either', async () => {
  const { pairing, secret, questions, over } = world.open();
  const phone = await world.call();
  await phone.prove({ secret });
  const question = await questions.next();
  onceStored(() => dispute(question.member));
  await pairing.approve(question.id);
  expect(await over).toEqual(ended('in_dispute'));
  expect(world.joined).toEqual([]);
});

test('approved twice it is let in once', async () => {
  const { pairing, secret, questions } = world.open();
  const phone = await world.call();
  await phone.prove({ secret });
  const question = await questions.next();
  await Promise.all([pairing.approve(question.id), pairing.approve(question.id)]);
  expect(world.joined).toHaveLength(1);
  expect(world.events.filter((event) => event === 'told 1')).toHaveLength(1);
});

test('on a full disk nobody is let in, and the operator is told why', async () => {
  const { pairing, secret, questions, over } = world.open();
  const phone = await world.call();
  await phone.prove({ secret });
  const question = await questions.next();
  await whenListIsFull(() => pairing.approve(question.id));
  expect(await over).toEqual(ended('not_stored'));
  expect(phone.isClosed()).toBe(true);
  expect(phone.got.all).toHaveLength(1);
  expect(world.box.members.standing(question.member)).toBe('stranger');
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
  await world.box.members.take([{ from, texts: [removed({ id: question.member })] }]);
  await pairing.approve(question.id);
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
  await pairing.approve(question.id);
  expect(await over).toEqual(ended('other_type'));
  expect(phone.isClosed()).toBe(true);
  expect(world.box.members.all().at(-1)?.type).toBe('limited');
});

test.each([
  ['app', { as: 'app' }, undefined],
  ['app', { as: 'box' }, 'says_box'],
  ['full', { as: 'box' }, undefined],
  ['limited', { as: 'box' }, undefined],
  ['full', { as: 'app' }, 'says_app'],
  ['limited', { as: 'app' }, 'says_app'],
  ['full', {}, 'says_nothing'],
  ['app', {}, 'says_nothing'],
] as const)('a link for %s, opened by %j: the warning is %s', async (type, sort, warning) => {
  const { pairing, secret, questions } = world.open(type);
  const phone = await world.call();
  await phone.prove({ secret, name: 'a\nb‮', ...sort });
  const question = await questions.next();
  expect(question).toMatchObject({ type, name: 'a b' });
  expect(question.warning).toBe(warning);
  expect(Object.isFrozen(question)).toBe(true);
  await pairing.approve(question.id);
  expect(world.box.members.all().at(-1)).toMatchObject({ type, name: 'a\nb‮' });
});
