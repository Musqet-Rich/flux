import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { ask, keepAll, listen, world } from '../../test/line-world.ts';
import type { ScriptedBox } from '../../test/scripted-box.ts';
import { add, person, remove } from '../../test/scripted-box.ts';
import type { Question } from '../connection/seam.ts';
import { Home } from './home.ts';

// A box that was removed, `thief`, and what it can do so that no honest box is left. The app was
// paired at it (3-security, 2.4).

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const asked = (questions: readonly Question[] | undefined): string[] | undefined =>
  questions?.map(({ is, member }) => `${is} ${member.id}`);
const idsOf = (some: readonly { id: string }[] | undefined): string[] | undefined =>
  some?.map(({ id }) => id);
const withThief = async (count = 3) => {
  const made = await world(count, false);
  const [thief, one, two] = made.boxes as [ScriptedBox, ScriptedBox, ScriptedBox];
  await made.home.take(thief.records, thief.id);
  const removes = (member: ScriptedBox): void => {
    made.seam.questions?.answer({ is: 'remove', member: member.id });
  };
  return { ...made, thief, one, two, removes, asks: () => asked(made.home.questions.now()) };
};
const saysRemoved = (box: ScriptedBox): void => {
  box.welcome = async (end) => {
    await end.list();
    await end.say({ type: 'removed' });
  };
};
const worksAt = (box: ScriptedBox): Promise<void> =>
  vi.waitFor(() => {
    const got = box.calls.all.flatMap(({ got: { all } }) => all.map(({ type }) => type));
    expect(got).toContain('req');
  });

test('the one box that is left is asked about, also if only its own word tells of it', async () => {
  const { home, shelf, thief, one, removes, asks } = await withThief(2);
  await home.take([...one.records, remove(thief)], one.id);
  removes(thief);
  expect(home.boxes()).toEqual([]);
  expect(asks()).toEqual([`new ${one.id}`]);
  expect(home.questions.now()).toMatchObject([{ isLeft: true, through: { id: thief.id } }]);
  await vi.waitFor(async () => {
    const again = await Home.open(shelf);
    expect(asked(again?.questions.now())).toEqual([`new ${one.id}`]);
  });
  keepAll(home, [one]);
  expect(idsOf(home.boxes())).toEqual([one.id]);
  expect(asks()).toEqual([]);
});

test('over a line: remove the one, keep the other, and work goes there', async () => {
  const { home, seam, thief, one, removes, asks } = await withThief(2);
  one.records.push(remove(thief));
  const first = listen();
  seam.open(first);
  await first.ends.count(1);
  removes(thief);
  const second = listen();
  seam.open(second);
  await second.ends.count(1);
  expect(seam.trouble?.now()).toEqual({ state: 'no_box' });
  expect(asks()).toEqual([`new ${one.id}`]);
  keepAll(home, [one]);
  const line = seam.open(listen());
  line.send(ask('work', 'command.send'));
  await worksAt(one);
  line.close();
});

test('a machine that only a removed box tells of is not asked about', async () => {
  const { home, thief, one, removes, asks } = await withThief(2);
  keepAll(home, [one]);
  const machine = await person();
  await home.take([add(machine, 'full', thief)], thief.id);
  await home.take([...one.records, remove(thief)], one.id);
  removes(thief);
  expect(asks()).toEqual([]);
});

test('one that is named cannot swap the names', async () => {
  const { home, thief, one, asks } = await withThief(2);
  const named = (time: number, [first, second]: readonly [string, string]): string[] => [
    add(thief, 'full', thief, { name: first, time }),
    add(one, 'full', thief, { name: second, time }),
  ];
  const right = named(1, ['Old laptop', 'Office']);
  await home.take(right, thief.id);
  keepAll(home, [one]);
  await home.take([...right, remove(thief)], one.id);
  await home.take(named(9, ['Office', 'Old laptop']), thief.id);
  expect(asks()).toEqual([`named ${thief.id}`]);
  expect(home.questions.now()).toMatchObject([
    { member: { name: 'Old laptop' }, by: [{ id: one.id, name: 'Office' }] },
  ]);
});

test('nor can it name a box that was not kept yet, which tells its name itself', async () => {
  const { home, thief, one, removes, asks } = await withThief(2);
  const of = (box: ScriptedBox, name: string, time: number): string =>
    add(box, 'full', thief, { name, time });
  const right = [of(thief, 'Old laptop', 1), of(one, 'Office', 1)];
  await home.take(right, thief.id);
  await home.take([...right, remove(thief)], one.id);
  await home.take([of(thief, 'Office', 9), of(one, 'Old laptop', 9)], thief.id);
  expect(home.questions.now()).toMatchObject([
    { is: 'named', member: { name: 'Old laptop' }, by: [{ id: one.id, name: 'Office' }] },
    { is: 'new', member: { id: one.id, name: 'Office' } },
  ]);
  removes(thief);
  expect(asks()).toEqual([`new ${one.id}`]);
  expect(home.questions.now()).toMatchObject([{ member: { name: 'Office' } }]);
});

test('nor in the sentence on who says that this app was removed', async () => {
  const { home, thief, one } = await withThief(2);
  const right = [add(one, 'full', thief, { name: 'Office', time: 1 })];
  await home.take([...right, remove(thief)], one.id);
  await home.take([add(one, 'full', thief, { name: 'Old laptop', time: 9 })], thief.id);
  home.removed(one.id);
  expect(home.saidRemoved()).toMatchObject([{ id: one.id, name: 'Office' }]);
});

test('an app without a box was not removed for that, if nobody said so', async () => {
  const { home, box } = await world(1, false);
  home.answer({ is: 'remove', member: box.id });
  expect(home.boxes()).toEqual([]);
  expect(home.questions.now()).toEqual([]);
  expect(home.isRemoved()).toBe(false);
});

test('the word of a disputed box that this app was removed hides no question, and is no fact', async () => {
  const { home, seam, thief, one, two, removes, asks } = await withThief();
  keepAll(home, [one, two]);
  thief.records.push(remove(one), remove(two));
  one.records.push(remove(thief));
  two.records.push(remove(thief));
  saysRemoved(thief);
  for (let line = 0; line < 3; line += 1) {
    const heard = listen();
    seam.open(heard);
    // One after the other, as the app does it.
    // oxlint-disable-next-line no-await-in-loop
    await heard.ends.count(1);
  }
  expect(home.isRemoved()).toBe(false);
  expect(asks()).toContain(`named ${one.id}`);
  expect(seam.trouble?.now()).toMatchObject({ state: 'said_removed', by: [{ id: thief.id }] });
  removes(thief);
  const line = seam.open(listen());
  line.send(ask('work', 'command.send'));
  await worksAt(one);
  line.close();
});

test('nor does it hide the question about a box that nobody else tells of', async () => {
  const { home, thief, one, removes, asks } = await withThief(2);
  await home.take([...one.records, remove(thief)], one.id);
  home.removed(thief.id);
  removes(thief);
  expect(home.isRemoved()).toBe(false);
  expect(asks()).toEqual([`new ${one.id}`]);
  home.removed(one.id);
  expect(home.isRemoved()).toBe(true);
  expect(asks()).toEqual([]);
});

test('a phone that waits for an answer is no box that could be left', async () => {
  const { home, box } = await world(1, false);
  await home.take([...box.records, add(await person(), 'app', box)], box.id);
  home.removed(box.id);
  expect(home.isRemoved()).toBe(true);
});

test('of a box that says itself that it was removed, nobody else is shown to say so', async () => {
  const { home, one } = await withThief(2);
  keepAll(home, [one]);
  await home.take([remove(one)], one.id);
  expect(home.questions.now()).toMatchObject([{ is: 'named', member: { id: one.id }, by: [] }]);
});

test('this app is not asked about itself', async () => {
  const { app, home, one, two, thief } = await withThief();
  await home.take([remove(app), remove(two)], one.id);
  expect(home.questions.now().map(({ member }) => member.id)).not.toContain(app.id);
  expect(home.questions.now()[0]).toMatchObject({ is: 'named', by: [{ id: one.id }] });
  await home.take([remove(app)], thief.id);
  expect(home.questions.now().map(({ member }) => member.id)).not.toContain(app.id);
});

test('whoever names the most is asked about first, and one answer clears all of it', async () => {
  const { home, thief, one, removes, asks } = await withThief(2);
  keepAll(home, [one]);
  const many = await Promise.all(Array.from({ length: 20 }, () => person()));
  const made = many.flatMap((each) => [add(each, 'full', thief), remove(each)]);
  await home.take(made, thief.id);
  await home.take([remove(thief)], one.id);
  expect(asks()).toHaveLength(21);
  expect(asks()?.[0]).toBe(`named ${thief.id}`);
  removes(thief);
  expect(asks()).toEqual([]);
});

test('a tab that is looked at again knows what was answered in another', async () => {
  const { home, shelf, thief, one, two } = await withThief();
  await vi.waitFor(async () => {
    const there = await Home.open(shelf);
    expect(there?.questions.now()).toHaveLength(2);
  });
  const other = await Home.open(shelf);
  const heard = vi.fn<() => void>();
  other?.onAnswer(heard);
  home.answer({ is: 'remove', member: one.id });
  keepAll(home, [two]);
  // What only this tab knows stays.
  other?.removed(thief.id);
  await vi.waitFor(async () => {
    await other?.reread();
    expect(other?.questions.now()).toEqual([]);
  });
  expect(idsOf(other?.boxes())).toEqual([two.id]);
  expect(heard).toHaveBeenCalled();
  other?.answer({ is: 'keep', member: one.id });
  expect(other?.mayWork(two.id)).toBe(true);
  expect(idsOf(other?.boxes())).toEqual([two.id]);
});

test('a tab takes up from another one who said that this app was removed', async () => {
  const { home, shelf, box } = await world(1);
  const other = await vi.waitFor(async () => {
    const there = await Home.open(shelf);
    expect(there?.boxes()).toHaveLength(1);
    return there;
  });
  home.removed(box.id);
  await vi.waitFor(async () => {
    await other?.reread();
    expect(other?.isRemoved()).toBe(true);
  });
});

test('two tabs that heard of two types keep to one each', async () => {
  const { home, shelf, thief } = await withThief(2);
  const small = await person();
  await vi.waitFor(async () => {
    const there = await Home.open(shelf);
    expect(there?.questions.now()).toHaveLength(1);
  });
  const other = await Home.open(shelf);
  await home.take([add(small, 'limited', thief)], thief.id);
  // Not kept, as the disk is full.
  shelf.isBroken = true;
  await other?.take([add(small, 'full', thief)], thief.id);
  shelf.isBroken = false;
  await other?.reread();
  await home.take([remove(small)], thief.id);
  expect(home.inDispute()).toEqual([]);
  expect(other?.members.now().filter(({ id }) => id === small.id)).toMatchObject([
    { type: 'full' },
  ]);
  expect(other?.toPassOn().filter((text) => text.includes(`"id":"${small.id}"`))).toHaveLength(1);
});

test('a shelf that cannot be read, or has another key by now, changes nothing', async () => {
  const { home, shelf, asks } = await withThief();
  const before = asks();
  shelf.isBroken = true;
  await home.reread();
  shelf.isBroken = false;
  const other = await world(1);
  shelf.value = other.shelf.value;
  await home.reread();
  expect(asks()).toEqual(before);
});
