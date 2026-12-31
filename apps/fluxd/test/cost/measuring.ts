import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

import type { Act } from './acts-of.ts';
import type { HowItIs } from './box-program.ts';
import { inTurn } from './in-turn.ts';
import type { MeasuredBox } from './measured-box.ts';

const megabyte = 1_048_576;

// The longest calls that are told of each thing, and in ms how long one is at least.
const most = 14;
const least = 10;

const say = (lines: readonly string[]): void => {
  process.stdout.write(`${lines.join('\n')}\n`);
};
const round = (value: number): string => value.toFixed(value < 10 ? 1 : 0);
const mb = (bytes: number): string => `${round(bytes / megabyte)} MB`;

const sizeOf = (folder: string): string =>
  mb(
    readdirSync(folder, { recursive: true, encoding: 'utf8' })
      .map((one) => statSync(join(folder, one)))
      .reduce((sum, one) => sum + (one.isFile() ? one.size : 0), 0),
  );

const facts = (name: string, { held, all, files, used, late }: HowItIs, box: MeasuredBox): void => {
  say([
    `${name}: holds ${mb(held)} of ${mb(all)}, ${String(files)} files open, ${String(box.children())} programs; since then ${round(used)} ms of the processor, held up for ${round(late)} ms at most`,
  ]);
};

const middle = (all: readonly number[]): number =>
  all.toSorted((a, b) => a - b)[Math.floor(all.length / 2)] ?? 0;

// Of each function all its calls and the longest, each time the middle one of all times that it was done.
const callsIn = (all: readonly HowItIs[]): string[] => {
  const found = new Map(all.flatMap(({ calls }) => calls).map((one) => [one.place, one]));
  return [...found.values()]
    .map(({ place, from }) => {
      const its = all.map(({ calls }) => calls.find((one) => one.place === place));
      const usual = (which: 'all' | 'count' | 'time'): number =>
        middle(its.map((one) => one?.[which] ?? 0));
      return { place, from, sum: usual('all'), count: usual('count'), time: usual('time') };
    })
    .filter(({ sum }) => sum >= least)
    .toSorted((a, b) => b.sum - a.sum)
    .slice(0, most)
    .map(
      ({ place, from, sum, count, time }) =>
        `    ${round(sum)} ms in ${String(count)}, the longest ${round(time)}: ${place} < ${from.join(' < ')}`,
    );
};

const both = (values: readonly number[]): string =>
  `${round(values[0] ?? 0)} / ${round(middle(values))} ms`;

const often = [0, 1, 2, 3, 4];

// Each thing is done five times: the first and the middle one are told.
const act = async (box: MeasuredBox, name: string, does: Act, before?: Act): Promise<void> => {
  const all = await inTurn(often, async (at) => {
    if (before) {
      await before(at);
      await pause(400);
    }
    await box.watch();
    await does(at);
    // What it leaves to be done after it, such as the look of all sessions.
    await pause(400);
    return box.how();
  });
  const [late, used] = [all.map((one) => one.late), all.map((one) => one.used)];
  say([`${name}: held up for ${both(late)}, ${both(used)} of the processor`, ...callsIn(all)]);
};

// Until it has done all that it had to do, such as the index of the search.
const untilIdle = async (box: MeasuredBox): Promise<void> => {
  await box.how();
  await pause(3000);
  const { used } = await box.how();
  if (used > 150) await untilIdle(box);
};

const start = async (box: MeasuredBox): Promise<void> => {
  const how = await box.how();
  say([`the start: ${round(how.started)} ms`, ...callsIn([how])]);
  facts('after the start', how, box);
};

const quiet = async (box: MeasuredBox, minutes: number): Promise<void> => {
  await untilIdle(box);
  await box.watch();
  await pause(minutes * 60_000);
  const how = await box.how();
  facts(`${String(minutes)} quiet minutes`, how, box);
  const anHour = (how.used * 60) / minutes / 1000;
  say([`    an hour of that: ${round(anHour)} s of the processor`, ...callsIn([how])]);
};

export const measuring = { say, round, sizeOf, facts, start, untilIdle, quiet, act };
