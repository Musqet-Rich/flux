import type { Frame } from '@flux/protocol';
import { handshake } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import { doorWorld } from '../../test/door-world.ts';
import { added, person, removed } from '../../test/people.ts';
import { StartError } from '../start-error.ts';

const ask = (id: string): Frame => ({ type: 'req', id, method: 'sessions.list', params: {} });
const live: Frame = { type: 'live', topic: 'weather', data: 1 };

const faulty = (): never => {
  throw new StartError('a fault with something private in it');
};

test('a member that is served gets the list, gives its own, and then frames go both ways', async () => {
  const { box, member, visit, served, events } = await doorWorld();
  const app = visit(await member());
  const list = await app.greet();
  const all = box.members.all().map(({ id, heard }) => [id, heard]);
  expect(list).toEqual({
    type: 'members',
    records: box.members.listFor(box.id).records,
    heard: Object.fromEntries(all),
  });
  const { line, frames, gone } = await served.next();
  expect(line).toMatchObject({ type: 'app' });
  await app.say(ask('1'));
  await app.say({ type: 'wave' });
  await app.say(ask('2'));
  expect(await frames.next()).toEqual(ask('1'));
  expect(await frames.next()).toEqual(ask('2'));
  line.send(live);
  expect(await app.read()).toEqual(live);
  events.left(app.number);
  await gone;
  line.send(live);
  line.close();
  await app.data(new Uint8Array(100));
  expect(app.got.size()).toBe(0);
  // It went by itself.
  expect(app.isDropped()).toBe(false);
});

test('a full box is served as one, and a line that is closed throws the guest out', async () => {
  const { member, visit, served } = await doorWorld();
  const other = visit(await member('full'));
  expect(await other.greet()).not.toHaveProperty('heard');
  const { line, gone } = await served.next();
  expect(line.type).toBe('full');
  line.close();
  line.close();
  await Promise.all([gone, other.dropped]);
});

test('before the first frame of the caller the box says hello and nothing else', async () => {
  const { box, member, visit, door } = await doorWorld();
  const who = await member();
  const app = visit(who);
  await app.call();
  door.pass(await box.members.add({ key: (await person()).key, type: 'app', name: undefined }));
  // Nor is it told that it was removed: it has not shown yet that it is who it says.
  door.pass(box.members.remove(who.id));
  await visit(await member()).greet();
  expect(app.got.size()).toBe(0);
  await app.say({ type: 'members', records: [], more: true });
  expect(await app.read()).toEqual({ type: 'removed' });
});

test('a frame that does not open ends the line, and gets no answer', async () => {
  const { member, visit } = await doorWorld();
  const app = visit(await member());
  await app.call();
  // A hello can be played again by anybody. Without the key nothing opens.
  await app.data(new Uint8Array(200));
  expect(app.isDropped()).toBe(true);
  expect(app.got.size()).toBe(0);
});

test('a stranger and a limited member get no answer', async () => {
  const { box, member, visit, served } = await doorWorld();
  const guests = [await person(), await member('limited')].map((who) => ({
    who,
    guest: visit(who),
  }));
  await Promise.all(
    guests.map(async ({ who, guest }) => {
      const { hello } = await handshake.call(who.pair, box.pair.publicKey);
      await guest.data(hello);
      expect(guest.isDropped()).toBe(true);
      expect(guest.got.size()).toBe(0);
    }),
  );
  expect(served.size()).toBe(0);
});

test('what was sent for the connection before is no reason to throw a guest out', async () => {
  const { member, visit, events, served } = await doorWorld();
  const who = await member();
  const app = visit(who);
  await app.greet();
  const old = await Promise.all([app.seal(ask('1')), app.seal(ask('2'))]);
  // The room is hosted again. The relay does not know what was for the old host.
  events.left(app.number);
  const again = visit(who);
  await again.data(old[0]);
  await again.data(old[1]);
  await again.data(new Uint8Array(1));
  expect(again.isDropped()).toBe(false);
  await again.greet();
  await served.next();
  const { line } = await served.next();
  expect(line.id).toBe(who.id);
});

test('an app of another version gets our hello and has to go', async () => {
  const { visit } = await doorWorld();
  const app = visit(await person());
  await app.data(new TextEncoder().encode('{"v":4}'));
  const hello = JSON.parse(new TextDecoder().decode(await app.got.next())) as object;
  expect(hello).toMatchObject({ v: 3 });
  expect(app.isDropped()).toBe(true);
});

test('what one member brings goes to the others, also a removal that hits a third one', async () => {
  const { box, member, visit, served } = await doorWorld();
  const [a, b, c, fresh] = [await member(), await member('full'), await member(), await person()];
  const [one, two, three] = [visit(a), visit(b), visit(c)];
  await one.greet();
  await two.greet();
  await three.greet();
  await Promise.all([served.next(), served.next(), served.next()]);
  const news = [added(fresh, b), removed(c)];
  await one.say({ type: 'members', records: news });
  expect(await three.read()).toEqual({ type: 'removed' });
  expect(await two.read()).toEqual({ type: 'members', records: news });
  expect(box.members.standing(fresh.id)).toBe('served');
  // What everybody knows is not passed on again, and nobody gets back what it brought.
  await two.say({ type: 'members', records: news });
  await two.say(ask('1'));
  expect([one.got.size(), two.got.size()]).toEqual([0, 0]);
  // And a list that comes later does not make it a second line.
  expect(served.size()).toBe(0);
});

test('a frame before the list, and anything that does not open, ends the line', async () => {
  const { member, visit, served } = await doorWorld();
  const [who, other] = [await member(), await member()];
  const early = visit(who);
  await early.call();
  await early.say(ask('1'));
  await early.dropped;

  const [good, repeats, skips, nonsense] = [visit(other), visit(who), visit(who), visit(who)];
  await Promise.all([good.greet(), repeats.greet(), skips.greet(), nonsense.greet()]);
  const frame = await repeats.seal(ask('1'));
  await repeats.data(frame);
  await repeats.data(frame);
  await repeats.dropped;
  await skips.seal(ask('1'));
  await skips.say(ask('2'));
  await skips.dropped;
  await nonsense.say({ type: 'req' });
  await nonsense.dropped;
  expect(good.isDropped()).toBe(false);
  const all = await Promise.all([served.next(), served.next(), served.next(), served.next()]);
  // The one that it could read.
  expect(all.map(({ frames }) => frames.size()).toSorted((a, b) => a - b)).toEqual([0, 0, 0, 1]);
});

test('a fault in what answers a member ends that line only', async () => {
  const { member, visit, warnings, events } = await doorWorld({
    serve: () => ({ frame: faulty, gone: faulty }),
  });
  const [one, two] = [visit(await member()), visit(await member())];
  await one.greet();
  await two.greet();
  await one.say(ask('1'));
  await one.dropped;
  expect(two.isDropped()).toBe(false);
  events.over();
  expect(warnings).toEqual([
    'a device or box could not be answered, and has to connect again.',
    'something went wrong when a device or box had disconnected.',
    'something went wrong when a device or box had disconnected.',
  ]);
});

test('when the connection to the relay ends, all its guests are gone', async () => {
  const { member, visit, served, events } = await doorWorld();
  const app = visit(await member());
  await app.greet();
  const { gone } = await served.next();
  events.over();
  await gone;
  expect(app.isDropped()).toBe(false);
});

test('frames are dealt with in the order they came, also while records are taken', async () => {
  const { box, member, visit, served } = await doorWorld();
  const [who, other] = [await member(), await person()];
  const { take } = box.members;
  const { promise: taken, resolve } = Promise.withResolvers<void>();
  box.members.take = async (brought) => {
    await taken;
    return take(brought);
  };
  const app = visit(who);
  await app.call();
  const list = await app.seal({ type: 'members', records: [added(other, who)] });
  const both = [app.data(list), app.data(await app.seal(ask('1')))];
  await visit(await member()).greet();
  await served.next();
  resolve();
  await Promise.all(both);
  const { frames } = await served.next();
  expect(await frames.next()).toEqual(ask('1'));
});

test('a guest that leaves while the box is at work gets nothing, and is not served', async () => {
  const { box, member, visit, served, events } = await doorWorld();
  const who = await member();
  const calls = visit(who);
  const { hello } = await handshake.call(who.pair, box.pair.publicKey);
  const { standing } = box.members;
  box.members.standing = (id) => {
    events.left(calls.number);
    return standing(id);
  };
  await calls.data(hello);
  box.members.standing = standing;
  expect(calls.got.size()).toBe(0);

  const app = visit(who);
  const { take } = box.members;
  box.members.take = (brought) => {
    events.left(app.number);
    return take(brought);
  };
  await app.call();
  await app.data(await app.seal({ type: 'members', records: [added(await person(), who)] }));
  expect(served.size()).toBe(0);
});

test('once thrown out it is not listened to, whoever it says it is then', async () => {
  const { box, member, visit } = await doorWorld();
  const [stranger, who] = [await person(), await member()];
  const guest = visit(stranger);
  const [first, second] = await Promise.all([
    handshake.call(stranger.pair, box.pair.publicKey),
    handshake.call(who.pair, box.pair.publicKey),
  ]);
  await Promise.all([guest.data(first.hello), guest.data(second.hello)]);
  expect(guest.isDropped()).toBe(true);
  expect(guest.got.size()).toBe(0);
});

test('whoever answers a member hears once that it is gone', async () => {
  const gone = vi.fn<() => void>();
  const { box, member, visit } = await doorWorld({
    serve: () => ({ frame: vi.fn<() => void>(), gone }),
  });
  const who = await member();
  const app = visit(who);
  await app.greet();
  await app.data(await app.seal(ask('1')));
  box.members.remove(who.id);
  await app.dropped;
  expect(gone).toHaveBeenCalledOnce();
});
