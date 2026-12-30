import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import { awakeClock, type AwakeClock } from './awake-clock.ts';
import { lastAwake } from './last-awake.ts';

const second = 1000;
const minute = 60 * second;
const hour = 60 * minute;
const noon = 1_800_000_000_000;

interface World {
  folder: string;
  clock: AwakeClock;
  // The time goes on, and the processors count this much of it.
  pass: (time: number, counted?: number) => void;
  noted: () => number | undefined;
}

const world = async (before?: (folder: string) => void): Promise<World> => {
  const folder = await tempFolder();
  before?.(folder);
  let now = noon;
  let processors = 0;
  const clock = awakeClock(
    folder,
    () => now,
    () => processors,
  );
  return {
    folder,
    clock,
    pass: (time, counted = time) => {
      now += time;
      processors += counted;
    },
    noted: () => lastAwake(folder).read(),
  };
};

test.each([
  ['in time', 5 * second, 5 * second, false],
  ['a little late', 35 * second, 0, false],
  ['after a sleep', 35 * second + 1, 0, true],
  ['after a sleep that some of it was awake for', minute, 20 * second, true],
  ['after it was only busy', minute, minute, false],
  // Whatever the processors say, as that is not tried on a sleeping computer.
  ['too late for a busy one', 10 * minute + 1, 10 * minute, true],
  ['after the clock was put forward', 48 * hour, 5 * second, true],
  ['after the clock was put back', -48 * hour, 5 * second, false],
])('a beat %s', async (_, passed, counted, slept) => {
  const { clock, pass } = await world();
  expect(clock.beat()).toBe(false);
  pass(passed, counted);
  expect(clock.beat()).toBe(slept);
  // It is said once.
  pass(5 * second);
  expect(clock.beat()).toBe(false);
});

test('a system that does not tell of its processors: a late beat is a sleep', async () => {
  let now = noon;
  const clock = awakeClock(
    await tempFolder(),
    () => now,
    () => {},
  );
  clock.beat();
  now += minute;
  expect(clock.beat()).toBe(true);
});

test('the time is noted once a minute, and only when all is taken up', async () => {
  const { clock, pass, noted } = await world((folder) => {
    lastAwake(folder).write(noon - 30 * hour);
  });
  expect(noted()).toBe(noon - 30 * hour);
  expect(clock.asks(null)).toEqual({ since: noon - 30 * hour });
  clock.up();
  expect(noted()).toBe(noon);
  pass(minute - 1);
  clock.up();
  expect(noted()).toBe(noon);
  pass(1);
  clock.up();
  expect(noted()).toBe(noon + minute);
  expect(clock.asks(null)).toBeUndefined();
  // Put back, or the note would stay in the future.
  pass(-hour);
  clock.up();
  expect(noted()).toBe(noon + minute - hour);
});

test('without a note it is not known since when', async () => {
  const { clock } = await world();
  expect(clock.asks(null)).toEqual({ since: null });
  expect(clock.asks('carry-on')).toBeUndefined();
});

test('the mark of an update counts for one start', async () => {
  const { folder, clock, pass } = await world((here) => {
    lastAwake(here).write(noon - minute);
    lastAwake(here).markUpdate();
  });
  expect(clock.asks('ask')).toBeUndefined();
  clock.up();
  expect(lastAwake(folder).isUpdate()).toBe(false);
  pass(minute);
  expect(awakeClock(folder, () => noon + minute).asks('ask')).toEqual({ since: noon });
});

test('a note that cannot be written is tried again in a minute, and asks nobody here', async () => {
  const { folder, clock, pass, noted } = await world();
  const inTheWay = join(folder, 'last-awake.new');
  mkdirSync(inTheWay);
  clock.up();
  expect(noted()).toBeUndefined();
  expect(clock.asks(null)).toBeUndefined();
  rmSync(inTheWay, { recursive: true });
  pass(minute);
  clock.up();
  expect(noted()).toBe(noon + minute);
});

test('a mark that cannot be removed keeps the old note, or it would count for a crash', async () => {
  const { folder, clock, noted } = await world((here) => {
    lastAwake(here).write(noon - minute);
    // Not a file, so it is not removed.
    mkdirSync(join(here, 'updating'));
  });
  clock.up();
  expect(noted()).toBe(noon - minute);
  rmSync(join(folder, 'updating'), { recursive: true });
  clock.up();
  expect(noted()).toBe(noon);
});
