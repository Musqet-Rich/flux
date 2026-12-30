import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { teamTrial } from './team-trial.ts';

// The trial of `team-trial.test.ts` with many seeds, started by hand:
// `node test/long-team-trial.ts <first seed> <last seed> <steps>`. Ends with 1 if a rule was broken.

const [first = 1, last = 50, count = 200] = process.argv.slice(2).map(Number);

const goOn = async (seed: number): Promise<void> => {
  if (seed > last) return;
  const folder = await mkdtemp(join(tmpdir(), 'flux-trial-'));
  const { wrong, steps, kills, wakes } = await teamTrial(folder, seed, count);
  await rm(folder, { recursive: true });
  const facts = `seed ${String(seed)}: ${String(kills)} kills, ${String(wakes)} wakes`;
  process.stdout.write(`${facts}, ${String(wrong.length)} wrong\n`);
  if (wrong.length > 0) {
    process.exitCode = 1;
    process.stdout.write(`${[...wrong, 'The steps:', ...steps].join('\n')}\n`);
  }
  await goOn(seed + 1);
};

await goOn(first);
