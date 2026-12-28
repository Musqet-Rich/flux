import { keyPair, memberId } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { World } from '../../test/pairing-world.ts';
import { pairingWorld } from '../../test/pairing-world.ts';
import type { Phone } from '../../test/phone.ts';
import { during } from '../../test/during.ts';
import { tempFolder } from '../../test/temp-folder.ts';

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

const wrong = 'A'.repeat(22);
const idOf = ({ pair }: Phone): Promise<string> => memberId.of(pair.publicKey);
const ended = (why: string): unknown => ({ type: 'ended', why });
const seconds = (count: number): void => {
  vi.advanceTimersByTime(count * 1000);
};

test('lets one in: the same digits, then the record, the others, the list', async () => {
  const { pairing, secret, questions, over } = world.open();
  const phone = await world.call();
  const digits = await phone.prove({ secret, name: 'Phone', as: 'app' });
  const question = await questions.next();
  const id = await idOf(phone);
  expect(question).toEqual({
    id: expect.any(String) as string,
    member: id,
    digits,
    name: 'Phone',
    type: 'app',
  });
  // Before that it is told nothing, and nothing is stored.
  expect(phone.got.all).toHaveLength(1);
  expect(world.box.members.standing(id)).toBe('stranger');
  await pairing.approve(question.id);
  expect(await over).toEqual({ type: 'joined', id });
  expect(world.events).toEqual(['sent', 'told 1', 'sent', 'joined', 'over joined']);
  expect(await phone.read()).toEqual({ type: 'members', ...world.box.members.listFor(id) });
  expect(world.box.members.all().at(-1)).toMatchObject({ id, name: 'Phone', type: 'app' });
  expect(phone.isClosed()).toBe(false);
  // The channel goes on for whoever has it now.
  const [member] = world.joined;
  const frame = await member?.channel.seal('{"type":"hello"}');
  member?.line.send(frame as Uint8Array<ArrayBuffer>);
  expect(await phone.read()).toEqual({ type: 'hello' });
});

test('nobody is answered without an open pairing, before, after or when it is used', async () => {
  const early = await world.call();
  expect([early.isClosed(), early.got.all]).toEqual([true, []]);
  const { pairing, secret, questions } = world.open();
  const phone = await world.call();
  await phone.prove({ secret });
  await questions.next();
  const second = await world.call();
  await second.closed;
  expect(second.got.all).toEqual([]);
  pairing.cancel();
  const late = await world.call();
  expect([late.isClosed(), late.got.all]).toEqual([true, []]);
});

test('one that was removed has no way in here, and a member neither', async () => {
  const { secret } = world.open();
  const [out, member] = [await keyPair.make(), await keyPair.make()];
  await world.box.members.add({ key: out.publicKey, type: 'app' });
  world.box.members.remove(await memberId.of(out.publicKey));
  await world.box.members.add({ key: member.publicKey, type: 'app' });
  for (const phone of [await world.call(out), await world.call(member)]) {
    expect([phone.isClosed(), phone.got.all]).toEqual([true, []]);
  }
  expect(secret).toHaveLength(22);
});

test('three wrong tries end it, and every stranger is closed and told nothing', async () => {
  const { over } = world.open();
  const phones = [await world.call(), await world.call(), await world.call(), await world.call()];
  await Promise.all(phones.map((phone) => phone.finish()));
  for (const phone of phones.slice(0, 3)) {
    // eslint-disable-next-line no-await-in-loop -- one after another
    await phone.prove({ secret: wrong });
    // eslint-disable-next-line no-await-in-loop -- one after another
    await phone.closed;
  }
  expect(await over).toEqual(ended('wrong_tries'));
  await phones[3]?.closed;
  for (const phone of phones) expect(phone.got.all).toHaveLength(1);
  expect(world.events).not.toContain('closed twice');
});

test('the 21st stranger ends it, and closes the 20 before', async () => {
  const { over } = world.open();
  const phones = await Promise.all(Array.from({ length: 20 }, () => world.call()));
  await Promise.all(phones.map((phone) => phone.finish()));
  expect(phones.some((phone) => phone.isClosed())).toBe(false);
  const last = await world.call();
  expect(await over).toEqual(ended('too_many_connections'));
  expect([...phones, last].every((phone) => phone.isClosed())).toBe(true);
  expect(last.got.all).toEqual([]);
});

test('it lasts ten minutes, also if nobody calls', async () => {
  const { pairing, over } = world.open();
  seconds(599);
  expect(pairing.isOver).toBe(false);
  seconds(1);
  expect(await over).toEqual(ended('too_late'));
  expect(vi.getTimerCount()).toBe(0);
});

test('a stranger that says nothing for ten seconds is closed, and pairing stays open', async () => {
  const { pairing } = world.open();
  const phone = await world.call();
  await phone.finish();
  seconds(9);
  expect(phone.isClosed()).toBe(false);
  seconds(1);
  expect(phone.isClosed()).toBe(true);
  expect(pairing.isOver).toBe(false);
});

test('once one waits the others are closed, and it stays for as long as it takes', async () => {
  const { pairing, secret, questions, over } = world.open();
  const [phone, other] = [await world.call(), await world.call()];
  await other.finish();
  await phone.prove({ secret });
  const question = await questions.next();
  expect([phone.isClosed(), other.isClosed()]).toEqual([false, true]);
  seconds(24);
  expect(phone.got.all).toHaveLength(1);
  // Or it would give up on a box that says nothing.
  seconds(1);
  expect(await phone.read()).toEqual({ type: 'wait' });
  seconds(700);
  await pairing.approve(question.id);
  expect(await over).toMatchObject({ type: 'joined' });
});

test('what it says while it waits is a sign of life, unless it does not open', async () => {
  const { secret, questions, over } = world.open();
  const phone = await world.call();
  await phone.prove({ secret });
  await questions.next();
  const { channel } = await phone.finish();
  phone.at.data(await channel.seal('{"type":"members","records":["x"]}'));
  phone.at.data(await channel.seal('{"type":"wait"}'));
  // Long enough to open both.
  seconds(25);
  expect(await phone.read()).toEqual({ type: 'wait' });
  expect(phone.isClosed()).toBe(false);
  phone.at.data(new Uint8Array(40));
  expect(await over).toEqual(ended('newcomer_left'));
  expect(phone.isClosed()).toBe(true);
  expect(questions.all).toHaveLength(1);
});

test('too much at once closes one that waits', async () => {
  const { secret, questions, over } = world.open();
  const phone = await world.call();
  await phone.prove({ secret });
  await questions.next();
  const { channel } = await phone.finish();
  const frames = await Promise.all(Array.from({ length: 17 }, () => channel.seal('{}')));
  for (const frame of frames.slice(0, 16)) phone.at.data(frame);
  expect(phone.isClosed()).toBe(false);
  phone.at.data(frames[16] as Uint8Array<ArrayBuffer>);
  expect(await over).toEqual(ended('newcomer_left'));
});

test('if the one that waits goes away, it needs a new link', async () => {
  const { pairing, secret, questions, over } = world.open();
  const phone = await world.call();
  await phone.prove({ secret });
  const question = await questions.next();
  phone.at.gone();
  expect(await over).toEqual(ended('newcomer_left'));
  await pairing.approve(question.id);
  expect(world.box.members.standing(question.member)).toBe('stranger');
  // The same key on a new connection has a new question, and the old answer is not for it.
  const next = world.open();
  const again = await world.call(phone.pair);
  await again.prove({ secret: next.secret });
  const other = await next.questions.next();
  expect(other.member).toBe(question.member);
  expect(other.id).not.toBe(question.id);
  await next.pairing.approve(question.id);
  next.pairing.refuse(question.id);
  expect(next.pairing.isOver).toBe(false);
  next.pairing.refuse(other.id);
  expect(await next.over).toEqual(ended('refused'));
  expect(again.isClosed()).toBe(true);
  expect(world.box.members.standing(question.member)).toBe('stranger');
});

test('cancelled while a right proof is looked at, it lets nobody in', async () => {
  const { pairing, secret, questions, over } = world.open();
  const phone = await world.call();
  during('verify', () => {
    pairing.cancel();
  });
  await phone.prove({ secret });
  expect(await over).toEqual(ended('cancelled'));
  // The next pairing takes as long as that look, or longer.
  const next = world.open();
  const other = await world.call();
  await other.prove({ secret: next.secret });
  await next.questions.next();
  expect([phone.isClosed(), questions.all]).toEqual([true, []]);
});

test('gone while its proof is looked at, it is not asked about', async () => {
  const { secret, questions, over } = world.open();
  const phone = await world.call();
  during('verify', () => {
    phone.at.gone();
  });
  await phone.prove({ secret });
  expect(await over).toEqual(ended('newcomer_left'));
  expect(questions.all).toEqual([]);
});

test('gone before the box has answered, nothing is sent to it', async () => {
  world.open();
  const phone = await world.call();
  phone.at.gone();
  const next = await world.call();
  await next.finish();
  expect(phone.got.all).toEqual([]);
});

test('says once that it is over', async () => {
  const { pairing, over } = world.open();
  pairing.cancel();
  pairing.cancel();
  await over;
  expect(world.events).toEqual(['over cancelled']);
});

test('gone before that, the link still works for the next', async () => {
  const { secret, questions } = world.open();
  const [phone, next] = [await world.call(), await world.call()];
  await phone.prove({ secret });
  phone.at.gone();
  await next.prove({ secret });
  expect((await questions.next()).member).toBe(await idOf(next));
});

test('a second message before the first is judged closes the line', async () => {
  const { pairing, secret, questions } = world.open();
  const phone = await world.call();
  const { pair, channel } = await phone.finish();
  const { frame } = await pair({ secret });
  const more = await channel.seal('{}');
  phone.at.data(frame);
  phone.at.data(more);
  expect(phone.isClosed()).toBe(true);
  expect(questions.all).toEqual([]);
  pairing.cancel();
});

test('a message before the hello of the box closes the line', async () => {
  world.open();
  const phone = await world.call();
  phone.at.data(new Uint8Array(40));
  expect(phone.isClosed()).toBe(true);
  expect(phone.got.all).toEqual([]);
});
