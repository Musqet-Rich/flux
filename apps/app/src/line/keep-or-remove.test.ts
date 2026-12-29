import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Heard } from '../../test/line-world.ts';
import { ask, keepAll as keepNow, listen, world } from '../../test/line-world.ts';
import type { ScriptedBox } from '../../test/scripted-box.ts';
import { add, person, remove } from '../../test/scripted-box.ts';
import type { Line, Question } from '../connection/seam.ts';
import { Home } from './home.ts';

// What the operator says of the members, and what a line does with it (3-security, 2.4).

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

const time = 1_800_000_000_000;
// Waiting for something moves the clock.
const keepAll: typeof keepNow = (home, boxes) => {
  vi.setSystemTime(time);
  keepNow(home, boxes);
};
const isWork = ({ type }: { type: string }): boolean => type === 'req';
const gotWork = ({ calls }: ScriptedBox): boolean =>
  calls.all.some(({ got }) => got.all.some((one) => isWork(one)));
const worksAt = (box: ScriptedBox): Promise<void> =>
  vi.waitFor(() => {
    expect(gotWork(box)).toBe(true);
  });
const recordsOf = ({ calls }: ScriptedBox): string[] =>
  calls.all.flatMap(({ got }) =>
    got.all.flatMap((said) => (said.type === 'members' ? said.records : [])),
  );
const asksOf = ({ calls }: ScriptedBox): string[] =>
  calls.all.flatMap(({ got }) => got.all.flatMap((one) => (one.type === 'req' ? [one.id] : [])));
const asked = (questions: readonly Question[] | undefined): string[] | undefined =>
  questions?.map(({ is, member }) => `${is} ${member.id}`);

// The app was paired at `first` and knows the three from its list, and has not been answered.
const three = async () => {
  const made = await world(3, false);
  const [first, one, two] = made.boxes as [ScriptedBox, ScriptedBox, ScriptedBox];
  await made.home.take(first.records, first.id);
  const questions = () => asked(made.seam.questions?.now());
  const removes = (member: { id: string }): void => {
    vi.setSystemTime(time);
    made.seam.questions?.answer({ is: 'remove', member: member.id });
  };
  const work = (): Heard & { line: Line } => {
    const heard = listen();
    const line = made.seam.open(heard);
    line.send(ask('work', 'command.send'));
    return { ...heard, line };
  };
  return { ...made, first, one, two, questions, removes, work };
};

test('each member is asked about once, but this app and the box it was paired at', async () => {
  const { home, shelf, one, two, questions } = await three();
  expect(questions()).toEqual([`new ${one.id}`, `new ${two.id}`]);
  keepAll(home, [one]);
  expect(questions()).toEqual([`new ${two.id}`]);
  await vi.waitFor(async () => {
    const again = await Home.open(shelf);
    expect(asked(again?.questions.now())).toEqual([`new ${two.id}`]);
  });
});

test('an app and a limited box are asked about too, with their name and where they came in', async () => {
  const { home, first, one, two } = await three();
  keepAll(home, [one, two]);
  const [phone, small] = [await person(), await person()];
  const texts = [
    add(phone, 'app', one, { name: 'Old', time: 1 }),
    add(phone, 'app', one, { name: 'New\u202E\nphone', time: 2 }),
    add(small, 'from-later', small),
  ];
  await home.take(texts, first.id);
  expect(home.questions.now()).toEqual([
    {
      is: 'new',
      member: { id: phone.id, type: 'app', name: 'New phone' },
      through: { id: one.id, type: 'full', name: undefined },
      isLeft: false,
    },
    {
      is: 'new',
      member: { id: small.id, type: 'limited', name: undefined },
      through: undefined,
      isLeft: false,
    },
  ]);
});

test('one that is kept is added anew through the box in reach, as its first record has it', async () => {
  const { home, first, one, two, questions, work } = await three();
  const small = await person();
  const more = { name: 'Attic', glow: 1 };
  await home.take([add(small, 'from-later', one, more)], first.id);
  const { line } = work();
  await worksAt(first);
  keepAll(home, [small]);
  const kept = { kind: 'add', id: small.id, type: 'from-later', key: small.pair.publicKey, time };
  const text = JSON.stringify({ ...kept, through: first.id, name: 'Attic' });
  await vi.waitFor(() => {
    expect(recordsOf(first)).toContain(text);
  });
  expect(questions()).toEqual([`new ${one.id}`, `new ${two.id}`]);
  // Once, also when something else is answered. And to every other box from then on.
  keepAll(home, [two]);
  await vi.waitFor(() => {
    expect(recordsOf(first).filter((one_) => one_.includes(`"id":"${two.id}"`))).toHaveLength(2);
  });
  expect(recordsOf(first).filter((each) => each === text)).toHaveLength(1);
  expect(home.toPassOn()).toContain(text);
  line.close();
});

test('an answer without a box in reach is written down with the next one, but not by itself', async () => {
  const { home, first, one, two, open } = await three();
  for (const box of [first, two]) box.isAwake = false;
  keepAll(home, [one, two]);
  const { line } = await open();
  expect(line.box()).toBe(one.id);
  const mine = (): string[] => home.toPassOn().filter((text) => text.includes(`"time":${time}`));
  expect(mine().filter((text) => text.includes(`"id":"${two.id}"`))).toHaveLength(1);
  expect(mine().filter((text) => text.includes(`"id":"${one.id}"`))).toHaveLength(0);
  expect(mine()[0]).toContain(`"through":"${one.id}"`);
  line.close();
});

test('a box for which the operator has not vouched writes no answer down', async () => {
  const { home, first, one, two, open } = await three();
  for (const box of [first, two]) box.isAwake = false;
  keepAll(home, [two]);
  const { line } = await open();
  expect(line.box()).toBe(one.id);
  expect(home.toPassOn().some((text) => text.includes(`"time":${time}`))).toBe(false);
  line.close();
});

test('a removal by the operator counts at once, is told at once, and frees whom only that one named', async () => {
  const { home, first, one, two, questions, removes, work } = await three();
  keepAll(home, [one, two]);
  await home.take([remove(first), remove(two)], one.id);
  await home.take([remove(one)], two.id);
  expect(home.boxes()).toEqual([]);
  expect(questions()).toEqual([`named ${first.id}`, `named ${two.id}`, `named ${one.id}`]);
  removes(one);
  expect(home.boxes().map(({ id }) => id)).toEqual([first.id, two.id]);
  expect(questions()).toEqual([]);
  const { line } = work();
  await worksAt(first);
  const gone = JSON.stringify({ kind: 'remove', id: one.id, time });
  expect(recordsOf(first)).toContain(gone);
  expect(recordsOf(first)).not.toContain(remove(two));
  expect(home.inDispute()).toEqual([]);
  removes(two);
  await vi.waitFor(() => {
    expect(recordsOf(first)).toContain(JSON.stringify({ kind: 'remove', id: two.id, time }));
  });
  line.close();
});

test('the box in reach is left as soon as the operator removes it', async () => {
  const { home, first, one, two, removes, work } = await three();
  keepAll(home, [one, two]);
  const { ends } = work();
  await worksAt(first);
  removes(first);
  expect(ends.all).toHaveLength(1);
  work();
  await worksAt(one);
  expect(recordsOf(first)).not.toContain(JSON.stringify({ kind: 'remove', id: first.id, time }));
});

test('without a dispute a box that was not answered for gets work as any other', async () => {
  const { first, one, two, work } = await three();
  for (const box of [first, two]) box.isAwake = false;
  const { line } = work();
  await worksAt(one);
  expect(gotWork(first)).toBe(false);
  line.close();
});

test('its word opens a dispute, and in one it gets no work before the answer', async () => {
  const { home, first, one, two, work } = await three();
  for (const box of [first, two]) box.isAwake = false;
  one.records.push(remove(two));
  const { line, ends } = work();
  line.send(ask('look'));
  await worksAt(one);
  await vi.advanceTimersByTimeAsync(6000);
  expect(asksOf(one)).toEqual(['look']);
  expect(home.boxes().map(({ id }) => id)).not.toContain(two.id);
  keepAll(home, [one]);
  await vi.waitFor(() => {
    expect(asksOf(one)).toEqual(['look', 'work']);
  });
  expect(ends.all).toEqual([]);
  line.close();
});

test('the word of two is only settled if the operator has vouched for both', async () => {
  const { home, first, one, two, questions } = await three();
  keepAll(home, [two]);
  await home.take([remove(first)], one.id);
  await home.take([remove(first)], two.id);
  expect(home.toPassOn()).not.toContain(remove(first));
  expect(questions()).toContain(`named ${first.id}`);
  keepAll(home, [one]);
  expect(questions()).toEqual([]);
  expect(home.toPassOn()).toContain(remove(first));
});

test('in a dispute the line goes to a box that was answered for, if there is one', async () => {
  const { home, first, one, two, work } = await three();
  home.used(one.id);
  one.records.push(remove(two));
  // It was the last one, and the dispute begins with its own list.
  await work().ends.count(1);
  expect(gotWork(one)).toBe(false);
  expect(home.boxes().map(({ id }) => id)).toEqual([first.id, one.id]);
  const { line } = work();
  await worksAt(first);
  expect(gotWork(one)).toBe(false);
  line.close();
  expect(vi.getTimerCount()).toBe(0);
});

test('whoever came in through one that is out is asked about again', async () => {
  const { home, first, one, two, questions, removes } = await three();
  const late = await person();
  await home.take([add(late, 'full', one)], first.id);
  keepAll(home, [one, two, late]);
  expect(home.words(one.id).length).toBeGreaterThan(0);
  expect(questions()).toEqual([]);
  removes(one);
  expect(questions()).toEqual([`new ${late.id}`]);
  expect(home.questions.now()).toMatchObject([{ isLeft: true, through: { id: one.id } }]);
  keepAll(home, [late]);
  expect(questions()).toEqual([]);
  home.words(first.id);
  expect(questions()).toEqual([]);
  expect(home.toPassOn().at(-1)).toContain(`"through":"${first.id}"`);
});

test('of an id that nobody has added nothing is asked, and it is no dispute', async () => {
  const { home, first, one, two, questions } = await three();
  keepAll(home, [two]);
  await home.take([remove(await person())], first.id);
  expect(questions()).toEqual([`new ${one.id}`]);
  expect(home.mayWork(one.id)).toBe(true);
  await home.take([remove(two)], first.id);
  expect(home.mayWork(one.id)).toBe(false);
  expect(home.mayWork(first.id)).toBe(true);
});

test('a box that was up and got no work has had its turn', async () => {
  const { home, first, one, two, work, removes } = await three();
  await home.take([remove(two)], first.id);
  first.isAwake = false;
  const { line } = work();
  await vi.waitFor(() => {
    expect(line.box?.()).toBe(one.id);
  });
  await vi.advanceTimersByTimeAsync(6000);
  line.close();
  expect(gotWork(one)).toBe(false);
  removes(two);
  expect(home.boxes().map(({ id }) => id)).toEqual([first.id, one.id]);
});
