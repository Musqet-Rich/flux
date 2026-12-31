// @full-writes
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { looksInstalled } from '../../test/looks-installed.ts';
import { removeIn } from '../../test/remove-in.ts';
import { type RemoveWorld, removeWorld } from '../../test/remove-world.ts';
import { serviceLeft } from '../../test/service-left.ts';
import { isWhole } from '../install/is-whole.ts';

// `fluxd remove`, killed ahead of each step on the disk. The same again goes on with it, or, once there is no
// fluxd any more to type it to, the line that installs and then the same.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

// Whoever changes the removal counts anew, so that no step is left out.
const last = 30;

test('this is how many steps there are', async () => {
  const world = await removeWorld(installer);
  serviceLeft(world);
  expect((await removeIn(world)).out).toBe(`0 after ${String(last)} steps\n`);
});

// Installs it once more if there is none any more.
const goOn = async (world: RemoveWorld): Promise<void> => {
  const { inForce, versions } = world.places;
  if (existsSync(inForce)) {
    // As long as that says which one runs, all of it is there.
    expect(isWhole(join(versions, version), version, world.github.keys)).toBe(true);
    return;
  }
  const { code, error } = await world.type({ args: ['--keep-box'] });
  expect({ code, error }).toEqual({ code: 0, error: '' });
  looksInstalled(world);
};

const steps = Array.from({ length: last }, (_, at) => at + 1);

test.each(steps)(
  'killed ahead of step %i',
  async (killAt) => {
    const world = await removeWorld(installer);
    serviceLeft(world);
    const before = readFileSync(join(world.data, 'key'), 'utf8');
    expect((await removeIn(world, killAt)).signal).toBe('SIGKILL');
    await goOn(world);
    expect(await world.remove()).toMatchObject({ code: 0 });
    // Folders that one that was cut off left empty are not in the new list, so they stay and are named.
    const left = world.made().filter((name) => name.startsWith('.local'));
    expect(left.filter((name) => !['.local', '.local/share', '.local/bin'].includes(name))).toEqual(
      [],
    );
    expect(readFileSync(join(world.data, 'key'), 'utf8')).toBe(before);
  },
  20_000,
);
