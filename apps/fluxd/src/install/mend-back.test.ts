// @full-writes
import { appendFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { mendWorld, type MendWorld, next, third } from '../../test/mend-world.ts';

// What `--keep-box` leaves to go back to, and what it says if nobody can tell what was in force.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

const spoil = ({ places }: MendWorld, one: string): void => {
  appendFileSync(join(places.versions, one, 'fluxd.mjs'), '\n// changed\n');
};
const inForce = ({ places }: MendWorld): string => readFileSync(places.inForce, 'utf8');

// The first one is whole, and the next one is in force.
const twoThere = async (): Promise<MendWorld> => {
  const world = await mendWorld(installer);
  await world.keep({ version: next });
  return world;
};

test.each<[string, (world: MendWorld) => void]>([
  [
    'is damaged',
    (world) => {
      spoil(world, next);
    },
  ],
  [
    'is gone',
    ({ places }) => {
      rmSync(join(places.versions, next), { recursive: true });
    },
  ],
  [
    'cannot be read in in-force',
    (world) => {
      const text = inForce(world).replace(/^current .*$/mu, 'current ?');
      writeFileSync(world.places.inForce, text);
    },
  ],
])('the one in force %s: the way back leads to the one before it', async (_, damage) => {
  const world = await twoThere();
  damage(world);
  const ran = await world.keep({ version: third });
  expect(ran).toMatchObject({ code: 0, error: '' });
  // The highest is still known.
  expect(ran.out).not.toContain('Nothing says which');
  expect(inForce(world)).toBe(
    `current ${third} 24.11.0\nbefore ${version} 24.11.0\nhighest ${third}\n`,
  );
  await world.back();
  expect(inForce(world)).toContain(`current ${version} 24.11.0\n`);
  expect(await world.starts()).toContain(`fluxd ${version},`);
});

test('with only a damaged one there is no way back, and it says so', async () => {
  const world = await mendWorld(installer);
  spoil(world, version);
  await world.keep({ version: next });
  expect(inForce(world)).toBe(`current ${next} 24.11.0\nhighest ${next}\n`);
  expect(await world.back()).toContain('there is no version from before to go back to');
  expect(await world.starts()).toContain(`fluxd ${next},`);
});

test.each<[string, (file: string) => void]>([
  [
    'gone',
    (file) => {
      rmSync(file);
    },
  ],
  [
    'full of zeros',
    (file) => {
      writeFileSync(file, '\0'.repeat(80));
    },
  ],
])('in-force is %s: an older one goes in, and that is said first', async (_, damage) => {
  const world = await twoThere();
  damage(world.places.inForce);
  const ran = await world.keep();
  expect(ran).toMatchObject({ code: 0, error: '' });
  expect(ran.out).toContain(
    `Nothing says which fluxd was in force here, so ${version} may be older than what this box had. Its versions: ${version}, ${next}\nLoading fluxd ${version} …`,
  );
  expect(inForce(world)).toBe(`current ${version} 24.11.0\nhighest ${version}\n`);
});

test('where in-force is right nothing of that is said', async () => {
  const world = await twoThere();
  expect((await world.keep({ version: next })).out).not.toContain('Nothing says which');
});
