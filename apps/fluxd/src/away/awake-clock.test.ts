// @full-writes
import { buildStamp } from '@flux/protocol';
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
  // Put back, or the note would stay in the future.
  pass(-hour);
  clock.up();
  expect(noted()).toBe(noon + minute - hour);
});

// A laptop that is shut wakes for this long, so often.
const naps = (
  { clock, pass }: World,
  count: number,
  length = 2 * minute,
): ReturnType<AwakeClock['asks']>[] =>
  Array.from({ length: count }, () => {
    pass(3 * hour - length, 0);
    expect(clock.beat()).toBe(true);
    const asked = clock.asks(null);
    clock.up();
    pass(length);
    clock.up();
    return asked;
  });

test('short wakes add up to one long time away, which is asked about once', async () => {
  const laptop = await world((folder) => {
    lastAwake(folder).write(noon);
  });
  const { clock, noted } = laptop;
  clock.asks(null);
  clock.beat();
  clock.up();
  // Up to 24 hours less those two minutes.
  expect(naps(laptop, 8)).toEqual(Array.from({ length: 8 }));
  expect(noted()).toBe(noon);
  const asked = { since: noon };
  expect(naps(laptop, 1)).toEqual([asked]);
  // At once, and also at the end of that wake.
  const since = noon + 27 * hour;
  expect(noted()).toBe(since);
  expect(naps(laptop, 8)).toEqual(Array.from({ length: 8 }));
  expect(noted()).toBe(since);
  expect(naps(laptop, 1)).toEqual([{ since }]);
});

test('each start and each wake counts its ten minutes anew, and then the note moves', async () => {
  const laptop = await world((folder) => {
    lastAwake(folder).write(noon - hour);
  });
  const { folder, clock, pass, noted } = laptop;
  clock.asks(null);
  clock.beat();
  naps(laptop, 2, 10 * minute - 1);
  expect(noted()).toBe(noon - hour);
  pass(1);
  clock.up();
  const moved = noon + 6 * hour + 1;
  expect(noted()).toBe(moved);
  // From then on every minute, as before.
  pass(minute);
  clock.up();
  expect(noted()).toBe(moved + minute);
  // The same for a fluxd that starts again.
  let now = moved + 2 * minute;
  const next = awakeClock(folder, () => now);
  expect(next.asks(null)).toBeUndefined();
  next.up();
  expect(noted()).toBe(moved + minute);
  now += 10 * minute;
  next.up();
  expect(noted()).toBe(now);
});

test('a clock that is put back meanwhile makes it no longer', async () => {
  const { clock, pass, noted } = await world((folder) => {
    lastAwake(folder).write(noon - minute);
  });
  clock.asks(null);
  pass(-5 * hour);
  clock.up();
  pass(10 * minute);
  clock.up();
  expect(noted()).toBe(noon - 5 * hour + 10 * minute);
});

test('without a note it is not known since when', async () => {
  const { clock } = await world();
  expect(clock.asks(null)).toEqual({ since: null });
});

test('the first note of all is written at once, also if nobody is ever asked', async () => {
  const { clock, noted } = await world();
  expect(clock.asks('carry-on')).toBeUndefined();
  clock.up();
  expect(noted()).toBe(noon);
});

test('the mark of an update counts for one start', async () => {
  const { folder, clock, pass, noted } = await world((here) => {
    lastAwake(here).write(noon - minute);
    lastAwake(here).markUpdate(buildStamp.version);
  });
  expect(clock.asks('ask')).toBeUndefined();
  clock.up();
  // At once, though the note waits: a crash in the next minutes is no update.
  expect(lastAwake(folder).hasMark()).toBe(false);
  expect(noted()).toBe(noon - minute);
  pass(minute);
  expect(awakeClock(folder, () => noon + minute).asks('ask')).toEqual({ since: noon - minute });
});

test('a sleep after an update is asked about like any other', async () => {
  const { clock, pass } = await world((here) => {
    lastAwake(here).write(noon - minute);
    lastAwake(here).markUpdate(buildStamp.version);
  });
  expect(clock.asks('ask')).toBeUndefined();
  clock.up();
  pass(5 * minute, 0);
  expect(clock.asks('ask')).toEqual({ since: noon - minute });
});

test('it is known that an update ended the last fluxd, also once its mark is gone', async () => {
  const { folder, clock } = await world((here) => {
    lastAwake(here).markUpdate(buildStamp.version);
  });
  clock.up();
  expect(clock.isUpdated).toBe(true);
  expect(awakeClock(folder).isUpdated).toBe(false);
});

test('a note that cannot be written is tried again in a minute', async () => {
  const { folder, clock, pass, noted } = await world((here) => {
    lastAwake(here).write(noon - minute);
  });
  clock.asks(null);
  pass(10 * minute);
  const inTheWay = join(folder, 'last-awake.new');
  mkdirSync(inTheWay);
  clock.up();
  expect(noted()).toBe(noon - minute);
  rmSync(inTheWay, { recursive: true });
  pass(minute - 1);
  clock.up();
  expect(noted()).toBe(noon - minute);
  pass(1);
  clock.up();
  expect(noted()).toBe(noon + 11 * minute);
});

test('a note that could not be written: a wake asks nobody without need', async () => {
  const { folder, clock, noted } = await world();
  mkdirSync(join(folder, 'last-awake.new'));
  clock.up();
  expect(noted()).toBeUndefined();
  expect(clock.asks(null)).toBeUndefined();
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
