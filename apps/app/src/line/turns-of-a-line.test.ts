import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { machines } from '../../test/machines.ts';
import { add, remove } from '../../test/scripted-box.ts';
import { slowBoxes } from '../../test/slow-boxes.ts';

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
