import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { writes } from './writes.ts';
import { teamTrial } from './team-trial.ts';
import { trialCount, type TrialCounts } from './trial-count.ts';

// The trial of `team-trial.test.ts` with many seeds, started by hand:
// `node test/long-team-trial.ts <first seed> <last seed> <steps> <size>`. Its team has three Leads with three Builders
// each, or two with two, as in that test, if the size is 2. Here it is also compared what fluxd keeps of each
// manager with a full look. Ends with 1 if a rule was broken, or if some kind of step never came to anything in
// all of them.

const [first = 1, last = 50, count = 200, size] = process.argv.slice(2).map(Number);

// A kill is a store that refuses here, so nothing hangs on what the drive has kept.
writes.quick();

const each = size === 2 ? 2 : 3;

const all: TrialCounts[] = [];

const goOn = async (seed: number): Promise<void> => {
  if (seed > last) return;
  const folder = await mkdtemp(join(tmpdir(), 'flux-trial-'));
  const { wrong, steps, kills, wakes, work, counts } = await teamTrial(folder, seed, count, {
    leads: each,
    each,
    isCompared: true,
    isUpdated: true,
  });
  all.push(counts);
  await rm(folder, { recursive: true });
  const facts = `seed ${String(seed)}: ${String(kills)} kills, ${String(wakes)} wakes, before the ending ${JSON.stringify(work, (_, one: unknown) => (typeof one === 'number' ? Math.round(one * 100) / 100 : one))}`;
  process.stdout.write(`${facts}, ${String(wrong.length)} wrong\n`);
  if (wrong.length > 0) {
    process.exitCode = 1;
    process.stdout.write(`${[...wrong, 'The steps:', ...steps].join('\n')}\n`);
  }
  await goOn(seed + 1);
};

await goOn(first);

// Over all seeds each kind of step was taken, and did what it is for.
const counts = trialCount.sum(all);
const empty = trialCount.empty(counts);
if (empty.length > 0) process.exitCode = 1;
process.stdout.write(`${[...trialCount.lines(counts), ...empty].join('\n')}\n`);
