import { appendFileSync, readFileSync, readlinkSync, rmSync, symlinkSync } from 'node:fs';
import { cp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { isWhole } from '../src/install/is-whole.ts';
import { inForce } from '../src/service/in-force.ts';
import { version } from './install-world.ts';
import { box, mendWorld, type MendWorld, next } from './mend-world.ts';

export interface MendCase {
  // What it is to be afterwards.
  readonly to: string;
  readonly change: (world: MendWorld) => void;
  // Whoever changes the installation counts these anew, so that no step is left out.
  readonly count: number;
}

// Damaged, but it still starts, so it has to go on doing so.
const damage = ({ places }: MendWorld): void => {
  appendFileSync(join(places.versions, version, 'licences.txt'), 'x');
  appendFileSync(join(places.versions, version, 'fluxd.mjs'), '\n// changed\n');
  appendFileSync(places.starter, '\n# changed\n');
  rmSync(places.link);
};

export const mendCases = {
  later: { to: next, change: () => {}, count: 139 },
  damaged: { to: version, change: damage, count: 155 },
} satisfies Record<string, MendCase>;

const keep = ['--keep-box'];

// Up to the first here all is in the folder for temp files.
const first = 28;

export const countMend = async (installer: string, { to, change }: MendCase): Promise<string> => {
  const world = await mendWorld(installer);
  change(world);
  return (await world.direct({ isCounted: true, version: to, args: keep })).out;
};

// Killed ahead of that step, and then typed again. `install.test.ts` has the whole script do it.
const killAt = async (
  world: MendWorld,
  { to, change }: MendCase,
  step: number,
): Promise<Record<string, unknown>> => {
  change(world);
  const { places, github } = world;
  const { signal } = await world.direct({ killAt: step, version: to, args: keep });
  const startsAfterKill = /^fluxd 3\.0\.0-rc\.[12],/u.test(await world.starts());
  const { code } = await world.direct({ version: to, args: keep });
  const { current } = inForce.read(readFileSync(places.inForce, 'utf8'));
  return {
    step,
    signal,
    startsAfterKill,
    code,
    current: current?.version,
    isWhole: isWhole(join(places.versions, to), to, github.keys),
    starter: readFileSync(places.starter, 'utf8') === world.starter,
    link: readlinkSync(places.link) === places.starter,
    box: world.boxIs(),
  };
};

const right = {
  signal: 'SIGKILL',
  startsAfterKill: true,
  code: 0,
  isWhole: true,
  starter: true,
  link: true,
  box,
};

// The steps of one of `many` parts, all in one home folder, whose program is made as it was after each.
// Gives what was not as it has to be, and how many it did.
export const killInPart = async (
  installer: string,
  one: MendCase,
  { part, many }: { readonly part: number; readonly many: number },
): Promise<{ did: number; wrong: unknown[] }> => {
  const world = await mendWorld(installer);
  const { program, link, starter } = world.places;
  const saved = join(world.home, 'saved');
  await cp(program, saved, { recursive: true });
  const wrong: unknown[] = [];
  let did = 0;
  for (let step = first + part; step <= one.count; step += many) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- all in the same folder
    const found = await killAt(world, one, step);
    if (!isDeepStrictEqual(found, { ...right, step, current: one.to })) wrong.push(found);
    did += 1;
    const left = world.left().map((name) => join(world.temp, name));
    // oxlint-disable-next-line eslint/no-await-in-loop
    await Promise.all([program, ...left].map((path) => rm(path, { recursive: true })));
    // oxlint-disable-next-line eslint/no-await-in-loop
    await cp(saved, program, { recursive: true });
    rmSync(link);
    symlinkSync(starter, link);
  }
  return { did, wrong };
};

export const stepsIn = ({ count }: MendCase): number => count - first + 1;
