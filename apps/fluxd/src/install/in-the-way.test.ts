import {
  chmodSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { refused } from '../../test/install-refused.ts';
import { bundled } from '../../test/install-script.ts';
import { installWorld, type InstallWorld, version } from '../../test/install-world.ts';

// What can be where an installation would put something.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

const folders = ['.local', '.local/share', '.local/share/fluxd', '.local/bin'];

test.each(folders)('%s is a link or no folder', async (name) => {
  const world = await installWorld(installer);
  const path = join(world.home, name);
  const away = join(dirname(world.home), 'elsewhere');
  mkdirSync(path, { recursive: true, mode: 0o755 });
  renameSync(path, away);
  symlinkSync(away, path);
  expect(await refused(world)).toContain(`${path} is a link`);
  expect(readdirSync(away)).toEqual([]);
  rmSync(path);
  writeFileSync(path, '');
  expect(await refused(world)).toContain(`${path} is there already and is no folder`);
});

test.each(folders)('%s is open to others, until it is closed to them', async (name) => {
  const world = await installWorld(installer);
  const path = join(world.home, name);
  mkdirSync(path, { recursive: true, mode: 0o755 });
  chmodSync(path, 0o775);
  expect(await refused(world)).toContain(`chmod go-w '${path}'`);
  chmodSync(path, 0o757);
  expect(await refused(world)).toContain(`chmod go-w '${path}'`);
  chmodSync(path, 0o755);
  expect((await world.type()).code).toBe(0);
});

test('a home folder or one above it that others can write in is refused', async () => {
  const world = await installWorld(installer);
  chmodSync(world.home, 0o770);
  expect(await refused(world)).toContain(`Others can write in ${world.home}.`);
  chmodSync(world.home, 0o700);
  // For its group or for all.
  chmodSync(dirname(world.home), 0o770);
  expect(await refused(world)).toContain('which your home folder is in');
  chmodSync(dirname(world.home), 0o707);
  expect(await refused(world)).toContain('which your home folder is in');
  // As /tmp is: there nobody can move what is of another.
  chmodSync(dirname(world.home), 0o1777);
  expect((await world.type()).code).toBe(0);
});

test.each<[string, (world: InstallWorld) => string]>([
  [
    'another command',
    ({ places }) => {
      mkdirSync(places.bin, { recursive: true });
      writeFileSync(places.link, 'mine');
      return places.link;
    },
  ],
  [
    'a link to another program',
    ({ places }) => {
      mkdirSync(places.bin, { recursive: true });
      symlinkSync('/nowhere/fluxd', places.link);
      return places.link;
    },
  ],
  [
    'a folder of somebody',
    ({ places }) => {
      mkdirSync(places.program, { recursive: true });
      writeFileSync(join(places.program, 'letter'), 'mine');
      return places.program;
    },
  ],
])('%s in the way is named and stays', async (_, put) => {
  const world = await installWorld(installer);
  const path = put(world);
  expect(await refused(world)).toContain(
    `${path} is there already and is not from this installer.`,
  );
});
