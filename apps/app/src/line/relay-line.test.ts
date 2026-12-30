import type { ChannelMessage } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { BoxEnd } from '../../test/box-end.ts';
import { ask, hello, listen, world } from '../../test/line-world.ts';
import type { ScriptedBox } from '../../test/scripted-box.ts';
import { add, person, remove } from '../../test/scripted-box.ts';

// Which box a line goes to, and what waits for a second one (2-messages-versions, 3.1).

beforeEach(() => {
  vi.useFakeTimers({
    now: 1_800_000_000_000,
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const idsOf = (messages: readonly ChannelMessage[]): string[] =>
  messages.flatMap((one) => (one.type === 'req' ? [one.id] : []));
const isReq =
  (id: string) =>
  (one: ChannelMessage): boolean =>
    one.type === 'req' && one.id === id;
const three = async () => {
  const made = await world(3);
  const [one, two, last] = made.boxes as [ScriptedBox, ScriptedBox, ScriptedBox];
  return { ...made, one, two, last };
};

test('the box used last is tried first, then the others in turn', async () => {
  const { relay, home, one, two, last, open } = await three();
  one.isAwake = false;
  last.isAwake = false;
  const { line } = await open();
  expect(relay.called().slice(0, 2)).toEqual([one.id, two.id]);
  expect(line.box()).toBe(two.id);
  // The two that are away are asked for a second word, and stay behind it, the one asked last at the end.
  await vi.waitFor(() => {
    expect(relay.called()).toEqual([one.id, two.id, last.id, one.id]);
    expect(home.boxes().map(({ id }) => id)).toEqual([two.id, last.id, one.id]);
  });
  line.close();

  one.isAwake = true;
  const before = relay.called().length;
  await open();
  expect(relay.called()[before]).toBe(two.id);
});

test('a box to avoid comes last, and is reached if there is no other', async () => {
  const { relay, one, two, last, open } = await three();
  one.isAwake = false;
  last.isAwake = false;
  const { line } = await open([two.id]);
  expect(relay.called().slice(0, 3)).toEqual([one.id, last.id, two.id]);
  expect(line.box()).toBe(two.id);
});

test('without a box that is awake it is closed, and each was tried once', async () => {
  const { relay, seam, boxes } = await three();
  for (const box of boxes) box.isAwake = false;
  const { ends, ...events } = listen();
  seam.open(events);
  await ends.count(1);
  expect(relay.called()).toEqual(boxes.map(({ id }) => id));
  expect(seam.trouble?.now()).toEqual({ state: 'none' });
});

test('without the relay no other box is tried', async () => {
  const { relay, seam } = await three();
  relay.isReachable = false;
  const { ends, ...events } = listen();
  seam.open(events);
  await ends.count(1);
  expect(relay.sockets.all).toHaveLength(1);
});

const work = [
  ask('work', 'command.send'),
  ask('read'),
  ask('change', 'value.set'),
  ask('pair', 'pairing.open'),
  ask('more'),
];

test('work waits for the list of a second box, and reads do not', async () => {
  const { one, two, open } = await three();
  const { promise: told, resolve: tell } = Promise.withResolvers<void>();
  two.welcome = async (end) => {
    await told;
    await end.list();
  };
  const { line } = await open();
  for (const frame of work) line.send(frame);
  await one.end.got.wait(isReq('more'));
  const [second] = (await two.calls.count(1)) as [BoxEnd];
  await second.got.count(1);
  await one.end.say({ type: 'wait' });
  expect(idsOf(one.end.got.all)).toEqual(['read', 'more']);

  tell();
  await one.end.got.wait(isReq('pair'));
  expect(idsOf(one.end.got.all)).toEqual(['read', 'more', 'work', 'change', 'pair']);
  // That is all the second one was for. It has our list too.
  await second.got.count(2);
  await vi.waitFor(() => {
    expect(second.isOver).toBe(true);
  });
  expect(second.got.all).toEqual([
    { type: 'members', records: [], more: true },
    { type: 'members', records: expect.arrayContaining(two.records) },
  ]);
  line.send(ask('later', 'command.send'));
  await one.end.got.wait(isReq('later'));
});

test('work goes at once if the others are away, or there is no other', async () => {
  const { one, two, last, open } = await three();
  two.isAwake = false;
  last.isAwake = false;
  const { line } = await open();
  line.send(ask('work', 'command.send'));
  await one.end.got.wait(isReq('work'));

  vi.unstubAllGlobals();
  const alone = await world();
  const { line: only } = await alone.open();
  only.send(ask('work', 'command.send'));
  await alone.box.end.got.wait(isReq('work'));
  expect(alone.relay.sockets.all).toHaveLength(1);
});

test('work waits five seconds for a second box, and no longer', async () => {
  const { one, two, open } = await three();
  two.welcome = () => Promise.resolve();
  const { line } = await open();
  line.send(ask('work', 'command.send'));
  const [second] = await two.calls.count(1);
  await second?.got.count(1);
  vi.advanceTimersByTime(4999);
  line.send(ask('read'));
  await one.end.got.wait(isReq('read'));
  expect(idsOf(one.end.got.all)).toEqual(['read']);
  vi.advanceTimersByTime(1);
  await one.end.got.wait(isReq('work'));
  expect(second?.isOver).toBe(false);
});

test('a second box that is slow is still listened to, and may end the line', async () => {
  const { one, two, open } = await three();
  two.records.push(remove(one));
  two.welcome = () => Promise.resolve();
  const { line, ends } = await open();
  line.send(ask('work', 'command.send'));
  const [second] = (await two.calls.count(1)) as [BoxEnd];
  await second.got.count(1);
  vi.advanceTimersByTime(5000);
  await one.end.got.wait(isReq('work'));
  await second.list();
  await ends.count(1);
  expect(one.end.isOver).toBe(true);
});

test('a box that the second one names as removed gets no work, and is not used again', async () => {
  const { relay, one, two, open } = await three();
  two.records.push(remove(one));
  const { line, ends } = await open();
  line.send(ask('work', 'command.send'));
  await ends.count(1);
  expect(one.end.isOver).toBe(true);
  expect(idsOf(one.end.got.all)).toEqual([]);
  one.isAwake = false;
  const before = relay.called().length;
  const next = await open();
  next.line.send(ask('work', 'command.send'));
  await two.end.got.wait(isReq('work'));
  expect(relay.called()[before]).toBe(two.id);
  expect(next.line.box()).toBe(two.id);
});

test('a box that says in its own list that it was removed is left for the next', async () => {
  const { one, two, open } = await three();
  one.records.push(remove(one));
  const { line } = await open();
  expect(line.box()).toBe(two.id);
  expect(one.end.isOver).toBe(true);
  expect(one.end.got.all.map(({ type }) => type)).not.toContain('hello');
});

test('boxes that name each other are both left, until the operator is asked', async () => {
  const { seam, home, one, two, last, relay } = await three();
  await home.take([remove(two), remove(last)], one.id);
  await home.take([remove(one)], two.id);
  const { ends, ...events } = listen();
  seam.open(events);
  await ends.count(1);
  expect(relay.sockets.all).toEqual([]);
  expect(seam.trouble?.now()).toEqual({ state: 'no_box' });
});

test('one box that says that this app was removed is not believed for the others', async () => {
  const { seam, one, two, relay, open } = await three();
  one.welcome = (end) => end.say({ type: 'removed' });
  const { line } = await open();
  expect(line.box()).toBe(two.id);
  expect(seam.trouble?.now()).toEqual({ state: 'none' });
  line.close();
  const before = relay.called().length;
  await open();
  expect(relay.called().slice(before)).not.toContain(one.id);
});

test('a box that was paired since is used, and a limited one never', async () => {
  const { box, home, open } = await world();
  const [full, limited] = await Promise.all([person(), person()]);
  await open();
  await box.end.say({
    type: 'members',
    records: [add(full, 'full', box), add(limited, 'limited', box), add(limited, 'full', box)],
  });
  await vi.waitFor(() => {
    expect(home.boxes().map(({ id }) => id)).toEqual([box.id, full.id]);
  });
});

test('the hello goes to one box only, and only that one is listened to', async () => {
  const { seam, app, one, two, open } = await three();
  one.welcome = (end) => end.list({ heard: { [app.id]: 1 } });
  two.welcome = async (end) => {
    await end.list({ heard: { [app.id]: 2 } });
    await end.say(hello);
  };
  const { frames } = await open();
  const [second] = await two.calls.count(1);
  await second?.got.count(2);
  expect(one.end.got.all).toContainEqual(hello);
  expect(second?.got.all).not.toContainEqual(hello);
  expect(frames.all).toEqual([]);
  expect(seam.members?.now().map(({ heard }) => heard)).toContain(1);
  expect(seam.members?.now().map(({ heard }) => heard)).not.toContain(2);
});
