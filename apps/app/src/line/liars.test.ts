import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { firstLine, lie, liarWorld, numbers } from '../../test/liar-world.ts';
import { add, remove } from '../../test/scripted-box.ts';

// A removed box and one machine of its own never get work while anybody who knows is awake, and
// nothing they say of the others is passed on (3-security, 2.4).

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

test('its own machine is no second word, also if the first line is cut', async () => {
  const { gone, own, honest, work, worked, told, home } = await liarWorld();
  const lies = [add(own, 'full', gone), ...honest.map((box) => remove(box))];
  gone.records.push(...lies);
  own.records = [...gone.records];
  gone.welcome = async (end) => {
    await end.list({ more: true });
    end.end();
  };
  for (let line = 0; line < 3; line += 1) {
    // eslint-disable-next-line no-await-in-loop -- one line after the other is what this is about
    await work();
  }
  expect(worked).toEqual([]);
  expect(honest.map(({ calls }) => calls.all.length)).toEqual([1, 1]);
  expect(home.boxes()).toEqual([]);
  expect(told().filter((text) => lies.slice(1).includes(text))).toEqual([]);
});

test('those that slept through the lie are asked at the next line', async () => {
  const { gone, own, honest, work, worked, home } = await liarWorld();
  gone.records.push(add(own, 'full', gone), ...honest.map((box) => remove(box)));
  own.records = [...gone.records];
  for (const box of honest) box.isAwake = false;
  await work();
  // Nobody was there to say otherwise.
  expect(worked).toEqual([gone]);

  for (const box of honest) box.isAwake = true;
  await work();
  expect(worked).toEqual([gone]);
  expect(home.boxes()).toEqual([]);
});

test.each(Array.from({ length: 12 }, (_, at) => at + 1))(
  'whatever the two say, in a world made from the seed %i',
  async (seed) => {
    const chance = numbers(seed);
    const made = await liarWorld();
    const { gone, own, honest, work, worked, told } = made;
    await lie(made, chance);
    await firstLine(made, chance() < 0.4);
    for (let line = 0; line < 3; line += 1) {
      // eslint-disable-next-line no-await-in-loop -- one line after the other is what this is about
      await work();
    }
    expect(worked).not.toContain(gone);
    expect(worked).not.toContain(own);
    expect(told().filter((text) => honest.some((box) => text === remove(box)))).toEqual([]);
  },
);
