import type { ChannelMessage } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { BoxEnd } from '../../test/box-end.ts';
import { ask, listen, world } from '../../test/line-world.ts';
import type { ScriptedBox } from '../../test/scripted-box.ts';
import { add, person, remove } from '../../test/scripted-box.ts';

// A box that was removed, and says that the others were (3-security, 2.4). Work must not go to it
// while anybody who knows better is awake (2-messages-versions, 3.1).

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

const work = ask('work', 'command.send');
const isWork = (one: ChannelMessage): boolean => one.type === 'req' && one.id === 'work';
const emptyList = { type: 'members', records: [] };
// All that a box in dispute may hear.
const nothing = [{ ...emptyList, more: true }, emptyList];

// `liar` is the box used last.
const three = async () => {
  const made = await world(3);
  const [liar, one, two] = made.boxes as [ScriptedBox, ScriptedBox, ScriptedBox];
  return { ...made, liar, one, two };
};

test('a removed box that names all the others gets no work, and neither side is used', async () => {
  const { seam, liar, one, two, relay, open } = await three();
  liar.records.push(remove(one), remove(two));
  for (const box of [one, two]) box.records.push(remove(liar));
  const { line, ends } = await open();
  line.send(work);
  await ends.count(1);
  expect(liar.end.got.all.some(isWork)).toBe(false);
  expect(liar.end.isOver).toBe(true);

  const before = relay.called().length;
  const next = listen();
  seam.open(next);
  await next.ends.count(1);
  expect(relay.called()).toHaveLength(before);
  expect(seam.trouble?.now()).toEqual({ state: 'no_box' });
});

test('one that says nothing does not hide another that knows', async () => {
  const { liar, one, two, open } = await three();
  liar.records.push(remove(one), remove(two));
  one.welcome = () => Promise.resolve();
  two.records.push(remove(liar));
  const { line, ends } = await open();
  line.send(work);
  await ends.count(1);
  expect(liar.end.got.all.some(isWork)).toBe(false);
});

test('the word of a second box is not enough while one is in dispute', async () => {
  const { liar, one, two: friend, open } = await three();
  liar.records.push(remove(one));
  one.records.push(remove(liar));
  const { promise: told, resolve: tell } = Promise.withResolvers<void>();
  one.welcome = async (end) => {
    await told;
    await end.list();
  };
  const { line, ends } = await open();
  line.send(work);
  const [asked] = (await friend.calls.count(1)) as [BoxEnd];
  await vi.waitFor(() => {
    expect(asked.isOver).toBe(true);
  });
  tell();
  await ends.count(1);
  expect(liar.end.got.all.some(isWork)).toBe(false);
});

test('those that the second box names are asked too', async () => {
  const { liar, one: friend, two, open } = await three();
  friend.records.push(remove(two));
  two.records.push(remove(liar));
  const { line, ends } = await open();
  line.send(work);
  await ends.count(1);
  expect(liar.end.got.all.some(isWork)).toBe(false);
});

test('the word of a second box that is named itself is none', async () => {
  const { box, one, two, open } = await three();
  one.records.push(remove(one));
  two.records.push(remove(box));
  const { line, ends } = await open();
  line.send(work);
  await ends.count(1);
  expect(box.end.got.all.some(isWork)).toBe(false);
});

test('with the accused asleep, work goes on at once', async () => {
  const { liar, one, two, relay, open } = await three();
  liar.records.push(remove(one), remove(two));
  one.isAwake = false;
  two.isAwake = false;
  const { line, ends } = await open();
  line.send(work);
  await liar.end.got.wait(isWork);
  expect(new Set(relay.called())).toEqual(new Set([liar.id, one.id, two.id]));
  expect(ends.all).toEqual([]);
});

test('after an honest removal work goes on, and the removed box learns nothing', async () => {
  const { box, one, two: gone, open } = await three();
  box.records.push(remove(gone));
  const { line, ends } = await open();
  line.send(work);
  await box.end.got.wait(isWork);
  await vi.waitFor(() => {
    expect(gone.end.isOver).toBe(true);
  });
  // A box opens what it got in its own time.
  expect(await gone.end.got.count(2)).toEqual(nothing);
  expect(await one.end.got.count(2)).toHaveLength(2);
  expect(one.end.got.all).not.toEqual(nothing);
  expect(ends.all).toEqual([]);
});

test('one that is named as removed is asked however many name it, and learns nothing', async () => {
  const { box, one, two: gone, home, open } = await three();
  for (const other of [box, one]) other.records.push(remove(gone));
  await home.take([remove(gone)], box.id);
  await home.take([remove(gone)], one.id);
  const { line } = await open();
  line.send(work);
  await box.end.got.wait(isWork);
  expect(await gone.end.got.count(2)).toEqual(nothing);
});

test('of very many that are named some are asked, those known longest first', async () => {
  const { liar, one, two, relay, open } = await three();
  const strangers = await Promise.all(Array.from({ length: 40 }, () => person()));
  liar.records = [
    ...strangers.flatMap((each) => [add(each, 'full', liar), remove(each)]),
    ...liar.records,
    remove(one),
    remove(two),
  ];
  const { line, ends } = await open();
  line.send(work);
  await liar.end.got.wait(isWork);
  // The relay takes 30 calls a minute from one address.
  expect(relay.called()).toHaveLength(25);
  expect(relay.called()).toEqual(expect.arrayContaining([one.id, two.id]));
  expect(ends.all).toEqual([]);
});

// The box in reach names ten others. The first eight say nothing until they are told to.
const silent = async () => {
  const made = await world(11);
  const [box, ...named] = made.boxes as [ScriptedBox, ...ScriptedBox[]];
  box.records.push(...named.map((one) => remove(one)));
  for (const one of named.slice(0, 8)) one.welcome = () => Promise.resolve();
  const { line, ends } = await made.open();
  line.send(work);
  await Promise.all(named.slice(0, 8).map(({ calls }) => calls.count(1)));
  return { ...made, box, named, line, ends };
};

test('eight are asked at a time, and the next as one answers', async () => {
  const { relay, named, box, ends } = await silent();
  const [first, , , , , , , , ninth, last] = named;
  await first?.end.got.count(1);
  expect(relay.called()).toHaveLength(9);
  // Only the ninth says what ends the line.
  ninth?.records.push(remove(box));
  await first?.end.list();
  await ends.count(1);
  expect(last?.calls.all).toEqual([]);
  expect(box.end.got.all.some(isWork)).toBe(false);
});

test('after five seconds work goes, and nobody new is asked', async () => {
  const { relay, named, box, line } = await silent();
  await named[0]?.end.got.count(1);
  await vi.advanceTimersByTimeAsync(5000);
  await box.end.got.wait(isWork);
  await named[0]?.end.list();
  await vi.waitFor(() => {
    expect(named[0]?.end.isOver).toBe(true);
  });
  expect(relay.called()).toHaveLength(9);
  line.close();
});

test('if the second box says that this app was removed, that box is not used again', async () => {
  const { box, home, one, two, open } = await three();
  two.isAwake = false;
  one.welcome = (end) => end.say({ type: 'removed' });
  const { line } = await open();
  line.send(work);
  await box.end.got.wait(isWork);
  expect(home.boxes().map(({ id }) => id)).not.toContain(one.id);
});

test('one in dispute that said that this app was removed is not asked again', async () => {
  const { box, home, two, open } = await three();
  home.removed(two.id);
  box.records.push(remove(two));
  const { line } = await open();
  line.send(work);
  await box.end.got.wait(isWork);
  expect(two.calls.all).toEqual([]);
});

test('if the second box is away the next one is asked', async () => {
  const { box, one, two, open } = await three();
  one.isAwake = false;
  two.records.push(remove(box));
  const { line, ends } = await open();
  line.send(work);
  await ends.count(1);
  expect(box.end.got.all.some(isWork)).toBe(false);
});

test('closing the line closes the others too, and leaves no timer', async () => {
  const { box, one, two, open } = await three();
  box.records.push(remove(two));
  for (const other of [one, two]) other.welcome = () => Promise.resolve();
  const { line } = await open();
  await Promise.all([one, two].map(({ calls }) => calls.count(1)));
  line.close();
  expect([box, one, two].map(({ end }) => end.isOver)).toEqual([true, true, true]);
  expect(vi.getTimerCount()).toBe(0);
});
