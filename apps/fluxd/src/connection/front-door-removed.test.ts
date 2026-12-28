import type { Frame } from '@flux/protocol';
import { expect, test } from 'vitest';

import { doorWorld } from '../../test/door-world.ts';
import { added, person, removed } from '../../test/people.ts';

// Members that are not served any more, or never were for good.

const ask = (id: string): Frame => ({ type: 'req', id, method: 'sessions.list', params: {} });
const live: Frame = { type: 'live', topic: 'weather', data: 1 };

test('a member that was removed is told so, and gets nothing else', async () => {
  const { box, member, visit, served } = await doorWorld();
  const who = await member();
  box.members.remove(who.id);
  const app = visit(who);
  await app.call();
  await app.say({ type: 'members', records: [], more: true });
  expect(await app.read()).toEqual({ type: 'removed' });
  await app.dropped;
  expect(app.got.size()).toBe(0);
  expect(served.size()).toBe(0);
});

test('one in dispute, or whom only a removed box added, is told where that is settled', async () => {
  const { box, member, visit } = await doorWorld();
  const [a, b, c] = [await member('full'), await member('full'), await member('full')];
  const late = await person();
  await box.members.take([{ from: c.id, texts: [added(late, c, { type: 'app' })] }]);
  box.members.remove(c.id);
  await box.members.take([
    { from: a.id, texts: [removed(b)] },
    { from: b.id, texts: [removed(a)] },
  ]);
  expect([a, b, late].map(({ id }) => box.members.standing(id))).toEqual([
    'dispute',
    'dispute',
    'unanswered',
  ]);
  await Promise.all(
    [a, late].map(async (who) => {
      const guest = visit(who);
      await guest.call();
      await guest.say({ type: 'members', records: [], more: true });
      expect(await guest.read()).toEqual({ type: 'refused', see: box.id });
      await guest.dropped;
    }),
  );
});

test('a member that is removed loses all its lines at once, is told so, and the others hear it', async () => {
  const { box, door, member, visit, served } = await doorWorld();
  const [who, other] = [await member(), await member()];
  const [one, two, witness] = [visit(who), visit(who), visit(other)];
  await one.greet();
  await two.greet();
  await witness.greet();
  const lines = [await served.next(), await served.next()];
  const news = box.members.remove(who.id);
  door.pass(news);
  for (const { line } of lines) line.send(live);
  await Promise.all(lines.map(({ gone }) => gone));
  expect(await one.read()).toEqual({ type: 'removed' });
  expect(await two.read()).toEqual({ type: 'removed' });
  await Promise.all([one.dropped, two.dropped]);
  expect(await witness.read()).toMatchObject({ type: 'members', records: news.for(other.id) });
  expect(witness.isDropped()).toBe(false);
});

test('also if nobody has said that a member is out, nothing goes in or out', async () => {
  const { box, member, visit, served } = await doorWorld();
  const [who, other] = [await member(), await member()];
  const [asks, hears] = [visit(who), visit(other)];
  await asks.greet();
  await hears.greet();
  const [first, second] = [await served.next(), await served.next()];
  box.members.standing = () => 'removed';
  await asks.say(ask('1'));
  expect(await asks.read()).toEqual({ type: 'removed' });
  expect(first.frames.size()).toBe(0);
  second.line.send(live);
  await hears.dropped;
  expect(hears.got.size()).toBe(0);
});

test('a member that is removed while its list is sealed does not get the list', async () => {
  const { box, member, visit, served } = await doorWorld();
  const who = await member();
  const app = visit(who);
  await app.call();
  const before = await app.seal({ type: 'members', records: [], more: true });
  const dealt = app.data(before);
  // The box asks for the list in the same step in which it begins to seal it.
  const { listFor } = box.members;
  box.members.listFor = (id) => {
    const list = listFor(id);
    box.members.remove(id);
    return list;
  };
  await dealt;
  await app.dropped;
  expect(await app.read()).toEqual({ type: 'removed' });
  expect(app.got.size()).toBe(0);
  expect(served.size()).toBe(0);
});

test('a member that is removed while its records are read is not served', async () => {
  const { box, member, visit, served } = await doorWorld();
  const [who, other] = [await member(), await person()];
  const app = visit(who);
  const { take } = box.members;
  box.members.take = async (brought) => {
    const news = await take(brought);
    box.members.remove(who.id);
    return news;
  };
  await app.greet([added(other, who)]);
  await app.dropped;
  expect(served.size()).toBe(0);
});
