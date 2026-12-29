import type { ChannelMessage } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { BoxEnd } from '../../test/box-end.ts';
import type { Line } from '../connection/seam.ts';
import { ask, listen, world } from '../../test/line-world.ts';
import type { ScriptedBox } from '../../test/scripted-box.ts';
import { add, person, remove } from '../../test/scripted-box.ts';

// Calls to the other boxes that end without an answer. A box that was removed can bring them about,
// so they give no work, and the next line asks the others first (2-messages-versions, 3.1).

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

const isWork = (one: ChannelMessage): boolean => one.type === 'req' && one.id === 'work';
const silent = (): Promise<void> => Promise.resolve();
const drops = (end: BoxEnd): Promise<void> => {
  end.end();
  return Promise.resolve();
};
const dropsAfterList = async (end: BoxEnd): Promise<void> => {
  await end.list();
  end.end();
};

// Work that was sent before now has arrived: a line keeps the order, and what only asks goes at once.
const isPassed = async (line: Line, box: ScriptedBox): Promise<void> => {
  line.send(ask('look'));
  await box.end.got.wait((one) => one.type === 'req' && one.id === 'look');
};

// `last` is the box used last. `next` opens one more line with work on it.
const four = async () => {
  const made = await world(4);
  const [last, one, two, third] = made.boxes as [
    ScriptedBox,
    ScriptedBox,
    ScriptedBox,
    ScriptedBox,
  ];
  const next = () => {
    const heard = listen();
    const before = made.relay.called().length;
    const line = made.seam.open(heard);
    line.send(ask('work', 'command.send'));
    return { ...heard, line, called: () => made.relay.called().slice(before) };
  };
  const hasWork = (): boolean => last.calls.all.some(({ got }) => got.all.some(isWork));
  return { ...made, last, one, two, third, next, hasWork };
};

// The last box names both others and is gone before they have answered.
const cut = async () => {
  const made = await four();
  const { last, one, two, next } = made;
  last.records.push(remove(one), remove(two));
  last.welcome = dropsAfterList;
  for (const other of [one, two]) other.welcome = silent;
  await next().ends.count(1);
  last.welcome = (end) => end.list();
  return made;
};

test('a call that the relay refuses is no answer, and the next line asks the others first', async () => {
  const { last, one, two, relay, next, hasWork } = await four();
  relay.turnsAway.add(one.id);
  const first = next();
  await first.ends.count(1);
  expect(first.called()).toEqual([last.id, one.id]);
  expect(hasWork()).toBe(false);

  relay.turnsAway.clear();
  const { called } = next();
  await one.calls.count(1);
  await one.end.got.wait(isWork);
  // The last one had its turn.
  expect(called()).toEqual([two.id, one.id]);
  expect(hasWork()).toBe(false);
  // Once they have answered, the one that got the work is called first.
  one.end.end();
  const after = next();
  await one.calls.count(2);
  expect(after.called()[0]).toBe(one.id);
});

test('while the relay refuses the others, the last box is asked for its list at most', async () => {
  const { last, one, two, third, relay, next } = await cut();
  for (const { id } of [one, two]) relay.turnsAway.add(id);
  const [before, calls] = [relay.called().length, last.calls.all.length];
  await next().ends.count(1);
  await next().ends.count(1);
  await next().ends.count(1);
  expect(relay.called().length).toBeGreaterThan(before);
  for (const { calls: made } of [last, third]) {
    expect(made.all.slice(calls).some(({ got }) => got.all.some(isWork))).toBe(false);
  }
});

test('after a refused call those that are open may still answer', async () => {
  const { last, one, two, third, relay, home, next, hasWork } = await four();
  last.records.push(remove(one), remove(two));
  two.records.push(remove(last));
  two.welcome = silent;
  for (const { id } of [one, third]) relay.turnsAway.add(id);
  const { ends } = next();
  const [asked] = (await two.calls.count(1)) as [BoxEnd];
  await asked.got.count(1);
  expect(ends.all).toEqual([]);
  await asked.list();
  await ends.count(1);
  expect(home.boxes().map(({ id }) => id)).not.toContain(last.id);
  expect(hasWork()).toBe(false);
});

test('after a refused call nobody new is called', async () => {
  const { last, one, two, relay, next } = await four();
  const stranger = await person();
  last.records.push(remove(one));
  two.records.push(add(stranger, 'full', two), remove(stranger));
  relay.turnsAway.add(one.id);
  const { ends, called } = next();
  await ends.count(1);
  expect(two.end.isOver).toBe(true);
  expect(new Set(called())).toEqual(new Set([last.id, one.id, two.id]));
});

test('a box that is gone before the others have answered is not called before them', async () => {
  const { last, one, two, third, next, hasWork } = await cut();
  for (const other of [one, two]) {
    other.records.push(remove(last));
    other.welcome = (end) => end.list();
  }
  const { called } = next();
  // The operator has vouched for this one, and nobody names it.
  await vi.waitFor(() => {
    expect(third.calls.all.some(({ got }) => got.all.some(isWork))).toBe(true);
  });
  // Once it is named itself it is asked as well, only for its list.
  expect(new Set(called().slice(0, 2))).toEqual(new Set([one.id, two.id]));
  expect(hasWork()).toBe(false);
});

test('so it is with one that has named nobody: another gets the line', async () => {
  const { last, one, two, next, hasWork } = await four();
  last.welcome = dropsAfterList;
  one.welcome = silent;
  await next().ends.count(1);
  one.welcome = (end) => end.list();
  const { called } = next();
  await one.calls.count(2);
  await one.end.got.wait(isWork);
  expect(called().slice(0, 2)).toEqual([two.id, one.id]);
  expect(hasWork()).toBe(false);
});

test('without the relay no box hides another, and the order stays', async () => {
  const { last, one, home, relay, next } = await four();
  await home.take([remove(one)], last.id);
  relay.isReachable = false;
  await next().ends.count(1);
  const again = next();
  await again.ends.count(1);
  expect(again.called()).toEqual([last.id]);
});

test('the box of the line has five seconds of its own after the others were asked', async () => {
  const { one, two, third, relay, next } = await cut();
  const stranger = await person();
  third.welcome = async (end) => {
    // The relay lets the app call the stranger, and then says nothing at all.
    relay.answers = false;
    third.records.push(add(stranger, 'full', third), remove(stranger));
    await end.list();
  };
  const { called, line } = next();
  await Promise.all([one, two].map(({ calls }) => calls.count(2)));
  await Promise.all([one, two].map(({ end }) => end.got.count(1)));
  await vi.advanceTimersByTimeAsync(4900);
  await Promise.all([one, two].map(({ end }) => end.list()));
  await vi.waitFor(() => {
    expect(called()).toContain(stranger.id);
  });
  await vi.advanceTimersByTimeAsync(4000);
  await isPassed(line, third);
  expect(third.end.got.all.some(isWork)).toBe(false);
  await vi.advanceTimersByTimeAsync(1000);
  await third.end.got.wait(isWork);
});

test('others that stay silent are waited for five seconds, and then the next box is called', async () => {
  const { one, two, third, next, hasWork } = await cut();
  const { called } = next();
  await Promise.all([one, two].map(({ calls }) => calls.count(2)));
  await vi.advanceTimersByTimeAsync(4900);
  expect(called()).not.toContain(third.id);
  await vi.advanceTimersByTimeAsync(100);
  await third.calls.count(2);
  await third.end.got.wait(isWork);
  expect(hasWork()).toBe(false);
});

test('a new network while the others are asked first ends the line, and leaves no timer', async () => {
  const { one, two, next } = await cut();
  const { line, ends } = next();
  await Promise.all([one, two].map(({ calls }) => calls.count(2)));
  line.check?.(false);
  expect(ends.all).toEqual([]);
  line.check?.(true);
  expect(ends.all).toHaveLength(1);
  expect(vi.getTimerCount()).toBe(0);
});

test('with no box left to try after them, the others are not called', async () => {
  const { last, one, third, home, seam, next } = await cut();
  await home.take([remove(last), remove(third)], one.id);
  const { ends, called } = next();
  await ends.count(1);
  expect(called()).toEqual([]);
  expect(seam.trouble?.now()).toEqual({ state: 'no_box' });
});

test('a box that has said nothing hides nobody, and is called first again', async () => {
  const { last, one, two, third, next } = await four();
  last.welcome = drops;
  for (const other of [one, two, third]) other.isAwake = false;
  await next().ends.count(1);
  const again = next();
  await again.ends.count(1);
  expect(again.called()[0]).toBe(last.id);
});

test('a call that breaks is no answer: work waits for the five seconds', async () => {
  const { last, one, next, hasWork } = await four();
  one.welcome = drops;
  const { line } = next();
  const [broken] = (await one.calls.count(1)) as [BoxEnd];
  await vi.waitFor(() => {
    expect(broken.isOver).toBe(true);
  });
  await vi.advanceTimersByTimeAsync(4000);
  await isPassed(line, last);
  expect(hasWork()).toBe(false);
  await vi.advanceTimersByTimeAsync(1000);
  await last.end.got.wait(isWork);
});

test('a call that breaks makes room for the next of those in dispute', async () => {
  const { boxes, open } = await world(11);
  const [box, ...named] = boxes as [ScriptedBox, ...ScriptedBox[]];
  box.records.push(...named.map((each) => remove(each)));
  for (const each of named) each.welcome = drops;
  const { line } = await open();
  line.send(ask('work', 'command.send'));
  await Promise.all(named.map(({ calls }) => calls.count(1)));
  expect(box.end.got.all.some(isWork)).toBe(false);
});
