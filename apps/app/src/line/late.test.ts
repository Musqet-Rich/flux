import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { BoxEnd } from '../../test/box-end.ts';
import type { World } from '../../test/line-world.ts';
import { ask, listen, world } from '../../test/line-world.ts';
import type { ScriptedBox } from '../../test/scripted-box.ts';
import { add, person, remove } from '../../test/scripted-box.ts';
import { Home } from './home.ts';

// A box that takes the call and does not finish its list. Each thing it says is a sign of life, so
// only a limit on the whole of it lets the others be heard (2-messages-versions, 3.1).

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

const part = { type: 'members', records: [], more: true };
const isWork = ({ type }: { type: string }): boolean => type === 'req';
const gotWork = ({ calls }: ScriptedBox): boolean =>
  calls.all.some(({ got }) => got.all.some((one) => isWork(one)));
const silent = (): Promise<void> => Promise.resolve();
const order = (home: Home | undefined): string[] | undefined => home?.boxes().map(({ id }) => id);

// What was said is sealed, carried and opened in this time, which no timer here can hurry.
const carried = async (rounds = 20): Promise<void> => {
  if (rounds === 0) return;
  await crypto.subtle.digest('SHA-256', new Uint8Array(1000));
  await carried(rounds - 1);
};

const seconds = async (count: number): Promise<void> => {
  await vi.advanceTimersByTimeAsync(count * 1000);
  await carried();
};

// Five seconds at a time, and the box says something in each, until the line is over or `until`.
const drip = async (
  box: ScriptedBox,
  isOver: () => boolean,
  says: (after: number) => object = () => part,
  after = 5,
): Promise<number> => {
  await seconds(5);
  if (isOver()) return after;
  await box.end.say(says(after));
  await carried();
  return isOver() ? after : drip(box, isOver, says, after + 5);
};

const lineOf = ({ seam, relay }: World) => {
  const heard = listen();
  const before = relay.called().length;
  const line = seam.open(heard);
  line.send(ask('work', 'command.send'));
  return { ...heard, line, called: () => relay.called().slice(before) };
};

// Its last part comes after 70 seconds.
const slowly = (after: number): object => ({ ...part, more: after < 70 });

// Opens a line to a box that never finishes, and says how long it lasted.
const lasts = async (made: World, box: ScriptedBox): Promise<number> => {
  const calls = box.calls.all.length;
  const { ends } = lineOf(made);
  await box.calls.count(calls + 1);
  await box.end.got.count(1);
  await carried();
  return drip(box, () => ends.all.length > 0);
};

// `last` is the box used last, and never finishes. The others know that it was removed.
const three = async () => {
  const made = await world(3);
  const [last, one, two] = made.boxes as [ScriptedBox, ScriptedBox, ScriptedBox];
  for (const other of [one, two]) other.records.push(remove(last));
  last.welcome = silent;
  return { ...made, last, one, two };
};

test.each([
  ['a list that never ends', part],
  ['only that it is there', { type: 'wait' }],
])('after 20 seconds of %s the work goes to another', async (_, says) => {
  const made = await three();
  const { last, one, home } = made;
  const { ends, line } = lineOf(made);
  const [first] = (await last.calls.count(1)) as [BoxEnd];
  await first.got.count(1);
  expect(
    await drip(
      last,
      () => first.isOver,
      () => says,
    ),
  ).toBe(20);
  // Now it is named as removed, and is asked once more, for its list only.
  await last.calls.count(2);
  await seconds(5);
  await one.end.got.wait(isWork);
  expect(gotWork(last)).toBe(false);
  expect(order(home)).not.toContain(last.id);
  expect(ends.all).toEqual([]);
  line.close();
  expect(vi.getTimerCount()).toBe(0);
});

test('if nobody else can be reached it has twice as long each time, up to five minutes', async () => {
  const made = await world();
  const { box } = made;
  box.welcome = silent;
  expect(await lasts(made, box)).toBe(20);
  expect(await lasts(made, box)).toBe(40);
  expect(await lasts(made, box)).toBe(80);
  expect(await lasts(made, box)).toBe(160);
  expect(await lasts(made, box)).toBe(300);
  expect(await lasts(made, box)).toBe(300);
  expect(vi.getTimerCount()).toBe(0);
});

test('a very long list on a slow line gets through, and then the time is short again', async () => {
  const made = await world();
  const { box } = made;
  box.welcome = silent;
  expect(await lasts(made, box)).toBe(20);
  expect(await lasts(made, box)).toBe(40);
  const { ends, line } = lineOf(made);
  await box.calls.count(3);
  await box.end.got.count(1);
  const isUp = (): boolean => line.box?.() !== undefined;
  expect(await drip(box, isUp, slowly)).toBe(70);
  await box.end.got.wait(isWork);
  // The limit was only for the list.
  await seconds(30);
  expect(ends.all).toEqual([]);
  box.end.end();
  await ends.count(1);
  expect(await lasts(made, box)).toBe(20);
});

test('boxes that are only away leave the time as it is', async () => {
  const made = await world();
  const { box } = made;
  box.isAwake = false;
  await lineOf(made).ends.count(1);
  box.isAwake = true;
  box.welcome = silent;
  expect(await lasts(made, box)).toBe(20);
});

test('the next box has all of its own time', async () => {
  const made = await world(2);
  const [last, one] = made.boxes as [ScriptedBox, ScriptedBox];
  for (const each of [last, one]) each.welcome = silent;
  const { line } = lineOf(made);
  await last.calls.count(1);
  await last.end.got.count(1);
  await seconds(10);
  last.end.end();
  await one.calls.count(1);
  await one.end.got.count(1);
  await seconds(15);
  await one.end.list();
  await one.end.got.count(2);
  await carried();
  expect(line.box?.()).toBe(one.id);
  expect(one.calls.all).toHaveLength(1);
});

test('one that was late comes last, also after a reload, until it has a line again', async () => {
  const made = await world(3);
  const [last, one, two] = made.boxes as [ScriptedBox, ScriptedBox, ScriptedBox];
  for (const other of [one, two]) other.isAwake = false;
  last.welcome = silent;
  await lasts(made, last);
  const isLast = [one.id, two.id, last.id];
  expect(order(made.home)).toEqual(isLast);
  await vi.waitFor(async () => {
    expect(order(await Home.open(made.shelf))).toEqual(isLast);
  });
  last.welcome = (end) => end.list();
  const { line } = lineOf(made);
  // First it was asked for its list, as the others were.
  await last.calls.count(3);
  await last.end.got.wait(isWork);
  line.close();
  made.home.used(two.id);
  await vi.waitFor(async () => {
    expect(order(await Home.open(made.shelf))).toEqual([two.id, last.id, one.id]);
  });
});

test('after one was late, those it names are asked before it is called again', async () => {
  const made = await three();
  const { last, one, two } = made;
  const lies = { ...part, records: [remove(one), remove(two)] };
  last.welcome = (end) => end.say(lies);
  await lasts(made, last);
  expect(last.calls.all).toHaveLength(1);
  const { ends, called } = lineOf(made);
  await last.calls.count(2);
  await seconds(5);
  await ends.count(1);
  expect(new Set(called().slice(0, 2))).toEqual(new Set([one.id, two.id]));
  expect(gotWork(last)).toBe(false);
});

// The others were asked first, and said nothing for five seconds. Now the last box is called, and
// has not said anything yet.
const between = async () => {
  const made = await world(4);
  const [last, one, two, third] = made.boxes as [
    ScriptedBox,
    ScriptedBox,
    ScriptedBox,
    ScriptedBox,
  ];
  for (const other of [one, two, third]) other.welcome = silent;
  last.records.push(remove(one), remove(two));
  last.welcome = async (end: BoxEnd) => {
    await end.list();
    end.end();
  };
  await lineOf(made).ends.count(1);
  last.welcome = silent;
  const next = lineOf(made);
  await third.calls.count(2);
  await third.end.got.count(1);
  await vi.advanceTimersByTimeAsync(5000);
  await last.calls.count(2);
  await last.end.got.count(1);
  return { ...made, ...next, last, third };
};

test('the box that is called to be the one of the line is not its own second', async () => {
  const { last, third, called } = await between();
  third.end.end();
  await carried();
  await last.end.list();
  await last.end.got.wait(isWork);
  expect(called().filter((id) => id === last.id)).toHaveLength(1);
});

test('whoever ends before that box has its list does not make it sure', async () => {
  const { last, third, relay } = await between();
  const stranger = await person();
  third.end.end();
  await carried();
  // The relay lets the app call the stranger, and then says nothing.
  relay.answers = false;
  last.records.push(add(stranger, 'full', last), remove(stranger));
  await last.end.list();
  await vi.waitFor(() => {
    expect(relay.called()).toContain(stranger.id);
  });
  await seconds(4);
  expect(last.end.got.all.some(isWork)).toBe(false);
  await seconds(1);
  await last.end.got.wait(isWork);
});
