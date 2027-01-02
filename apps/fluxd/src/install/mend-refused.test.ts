// @full-writes
import {
  appendFileSync,
  chmodSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, onTestFinished, test } from 'vitest';

import { refused } from '../../test/install-refused.ts';
import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { mendWorld, type MendWorld, next } from '../../test/mend-world.ts';
import { holdFolder } from '../hold-folder.ts';
import { programLock } from '../update/program-lock.ts';

// Where `--keep-box` leaves an installed fluxd as it is.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

const keep = ['--keep-box'];
const theirs = 'is there already and is not from this installer';
const inForce = (...lines: string[]): string => lines.map((line) => `${line}\n`).join('');

test.each<[string, (world: MendWorld) => void, string]>([
  [
    'a later version in force',
    ({ places }) => {
      writeFileSync(places.inForce, inForce(`current ${next} 24.11.0`));
    },
    `this box had ${next} already`,
  ],
  [
    'a later version that it went back from to another one',
    ({ places }) => {
      const lines = ['current 3.0.0-rc.0 24.11.0', `highest ${next}`];
      writeFileSync(places.inForce, inForce(...lines));
    },
    `this box had ${next} already`,
  ],
  [
    'another command in the place of the link',
    ({ places }) => {
      rmSync(places.link);
      writeFileSync(places.link, 'mine');
    },
    theirs,
  ],
  [
    'a link in the place of the starter',
    ({ places }) => {
      rmSync(places.starter);
      symlinkSync('/bin/sh', places.starter);
    },
    theirs,
  ],
  [
    'a link in the place of the version',
    ({ places, home }) => {
      // All of it is right but the place.
      renameSync(join(places.versions, version), join(home, 'version'));
      symlinkSync(join(home, 'version'), join(places.versions, version));
    },
    theirs,
  ],
  [
    'a file in the place of the version',
    ({ places }) => {
      rmSync(join(places.versions, version), { recursive: true });
      writeFileSync(join(places.versions, version), 'mine');
    },
    theirs,
  ],
  [
    'a link that leads nowhere in the place of the version',
    ({ places }) => {
      rmSync(join(places.versions, version), { recursive: true });
      symlinkSync('/nowhere', join(places.versions, version));
    },
    theirs,
  ],
  [
    'a file of somebody in the version',
    ({ places }) => {
      writeFileSync(join(places.versions, version, 'letter'), 'mine');
    },
    theirs,
  ],
  [
    'versions that others can write in',
    ({ places }) => {
      chmodSync(places.versions, 0o770);
    },
    'chmod go-w',
  ],
  [
    'data of a later format',
    ({ data }) => {
      writeFileSync(join(data, 'data-format'), '2\n');
    },
    'a later fluxd wrote it',
  ],
])('%s: it says so and changes nothing', async (_, change, says) => {
  const world = await mendWorld(installer);
  // Something to mend, so that a change would show.
  appendFileSync(join(world.places.versions, version, 'licences.txt'), 'x');
  change(world);
  world.github.asked.length = 0;
  const before = world.texts();
  expect(await refused(world, { args: keep })).toContain(says);
  expect(world.texts()).toEqual(before);
  expect(world.github.asked).toEqual([]);
});

test.each([0, 0o500])('a version with the rights %o: it says how to open it', async (mode) => {
  const world = await mendWorld(installer);
  const folder = join(world.places.versions, version);
  chmodSync(folder, mode);
  const { code, error } = await world.keep();
  chmodSync(folder, 0o700);
  expect(code).toBe(1);
  expect(error).toContain(`Nothing was changed. To open it: chmod u+rwX '${folder}'`);
  expect(await world.starts()).toContain(`fluxd ${version},`);
});

test('so it does for an in-force that is closed', async () => {
  const world = await mendWorld(installer);
  const { inForce: file } = world.places;
  chmodSync(file, 0);
  expect(await refused(world, { args: keep })).toContain(`chmod u+rwX '${file}'`);
});

test('and for the folder of the program', async () => {
  const world = await mendWorld(installer);
  const { program } = world.places;
  chmodSync(program, 0);
  const { code, error } = await world.keep();
  chmodSync(program, 0o700);
  expect(code).toBe(1);
  expect(error).toContain(`Nothing was changed. To open it: chmod u+rwX '${program}'`);
  expect(await world.starts()).toContain(`fluxd ${version},`);
});

test('without a box and with nothing in force there is nothing to go on with', async () => {
  const world = await mendWorld(installer);
  rmSync(world.places.inForce);
  rmSync(world.data, { recursive: true });
  expect(await refused(world, { args: keep })).toContain(
    `There is no box in ${world.data} to go on with.`,
  );
  // As it says.
  expect((await world.type()).code).toBe(0);
});

test('an older one does not come after an update that ended while it was loading', async () => {
  const world = await mendWorld(installer);
  const { inForce: file, versions } = world.places;
  const updated = inForce(`current ${next} 24.11.0`, `before ${version} 24.11.0`);
  // It is started once before anything is put in place.
  world.publish(
    version,
    `import { writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(file)}, ${JSON.stringify(updated)});
console.log('fluxd ${version}, commit x');`,
  );
  const program = join(versions, version, 'fluxd.mjs');
  const before = readFileSync(program, 'utf8');
  const { code, error } = await world.keep();
  expect(code).toBe(1);
  expect(error).toContain(`this box had ${next} already`);
  expect(readFileSync(file, 'utf8')).toBe(updated);
  expect(readFileSync(program, 'utf8')).toBe(before);
});

test('a fluxd that no installer put there is not touched', async () => {
  const world = await mendWorld(installer);
  rmSync(world.places.list);
  const before = world.texts();
  const says = await refused(world, { args: keep, version: next });
  expect(says).toContain(`fluxd ${version} is installed already.`);
  expect(world.texts()).toEqual(before);
});

test('nor is one while somebody else changes it', async () => {
  const world = await mendWorld(installer);
  const release = programLock(world.places.program);
  onTestFinished(() => release?.());
  const says = await refused(world, { args: keep, version: next });
  expect(says).toContain('Wait until it is done, then type the same line again.');
  expect(await world.starts()).toContain(`fluxd ${version},`);
});

test.each(['darwin', 'linux'] as const)(
  'on %s nor is one while a fluxd that is not its service runs on the box',
  async (platform) => {
    const world = await mendWorld(installer);
    onTestFinished(holdFolder(world.data));
    const says = await refused(world, { platform, args: keep, version: next });
    expect(says).toContain(`another fluxd is running on ${world.data}. Stop it first`);
    expect(await world.starts()).toContain(`fluxd ${version},`);
  },
);
