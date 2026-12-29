import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { madeCalls } from '../../test/made-calls.ts';
import { machines } from '../../test/machines.ts';
import { add, person, remove } from '../../test/scripted-box.ts';
import { slowBoxes } from '../../test/slow-boxes.ts';
import { Home } from './home.ts';

const { gotWork, lineOf, silent } = slowBoxes;

// What a line does with the order of the boxes and with the time it gives them (`relay-line.ts`).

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

test('a box that says it was removed itself has had its turn too', async () => {
  const made = await machines(8);
  const { home, chain, honest, app, until } = made;
  const all = chain.map((box) => add(box, 'full', honest));
  // The honest one told of them all, so that they are not out with the first.
  await home.take([...all, add(app, 'app', honest)], honest.id);
  honest.isAwake = false;
  for (const box of chain) box.records = [...all, remove(box)];
  const { ends } = lineOf(made);
  await until(() => ends.all.length > 0, 60);
  expect(chain.filter(({ calls }) => calls.all.length > 0)).toHaveLength(3);
});

test('only a box that work could go to comes first from then on', async () => {
  const made = await machines(0);
  const { home, gone, honest, until, seam } = made;
  const order = (): string[] => home.boxes().map(({ id }) => id);
  // The honest one is up, and the other is still waited for.
  gone.welcome = silent;
  honest.records = gone.records;
  const before = order();
  const heard = { frame: () => {}, closed: () => {} };
  const short = seam.open(heard, [gone.id]);
  await until(() => short.box?.() === honest.id);
  short.close();
  expect(order()).toEqual(before);

  const long = seam.open(heard, [gone.id]);
  await until(() => long.box?.() === honest.id);
  await until(() => false, 7);
  long.close();
  expect(order()[0]).toBe(honest.id);
});

test('a line that work went on leaves no longer time behind', async () => {
  const made = await machines(0);
  const { gone, honest, until, after } = made;
  after(gone, 1000, () => {});
  honest.records = gone.records;
  const first = lineOf(made);
  await until(() => gotWork(honest));
  honest.end.end();
  await first.ends.count(1);

  honest.isAwake = false;
  const next = lineOf(made);
  expect(await until(() => next.ends.all.length > 0)).toBeLessThan(25);
});

test('one that named many that are not there, and is gone, does not keep the others out', async () => {
  const made = await machines(0);
  const { gone, honest, lines } = made;
  const nobody = await Promise.all(Array.from({ length: 30 }, () => person()));
  gone.records = [
    ...gone.records,
    ...nobody.map((one) => add(one, 'full', gone)),
    ...nobody.slice(0, 24).map((one) => remove(one)),
  ];
  gone.welcome = async (end) => {
    await madeCalls.listAndEnd(end);
    gone.isAwake = false;
  };
  madeCalls.takesAMinute(made, 30);
  // The others are asked first each time, and there are more of them than the relay lets us call.
  const { took } = await lines(() => gotWork(honest), 600);
  expect(gotWork(honest)).toBe(true);
  expect(took).toBeLessThan(300);
});

test('while the relay lets nobody in, each box keeps its place', async () => {
  const made = await machines(0);
  const { gone, home, relay } = made;
  gone.welcome = madeCalls.listAndEnd;
  await lineOf(made).ends.count(1);
  const before = home.boxes();
  const lets = vi.spyOn(relay, 'lets').mockReturnValue(false);
  // This one asks the others first.
  await lineOf(made).ends.count(1);
  expect(lets).toHaveBeenCalledTimes(1);
  expect(home.boxes()).toEqual(before);
});

test('a line that is up when the relay lets nobody else in leaves an order that can be read', async () => {
  const made = await machines(0);
  const { gone, honest, home, shelf } = made;
  honest.isAwake = false;
  // The first is up, the second is away, and there is no call left for the third.
  madeCalls.takesAMinute(made, 2);
  await lineOf(made).ends.count(1);
  expect(home.boxes().at(-1)?.id).toBe(gone.id);
  await vi.waitFor(async () => {
    expect((await Home.open(shelf))?.boxes()).toEqual(home.boxes());
  });
});
