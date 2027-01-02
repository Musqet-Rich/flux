import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { type RemoveWorld, removeWorld } from '../../test/remove-world.ts';
import { unitFile } from '../service/unit-file.ts';

// Where no systemd runs, `fluxd remove` cannot end a service, so it does not take the program from under it either.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

const onLinux = { launchd: undefined };
const unitOf = ({ home }: RemoveWorld, starter: string): string => {
  const file = unitFile.pathIn(home);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, unitFile.write({ starter, home, env: {} }));
  return file;
};

test('a service whose file is there is in the way until somebody deletes that', async () => {
  const world = await removeWorld(installer);
  const file = unitOf(world, world.places.starter);
  const before = world.made();
  for (const isWithData of [false, true]) {
    // oxlint-disable-next-line no-await-in-loop -- they share the home folder
    await expect(world.remove({ ...onLinux, isWithData })).rejects.toThrow(
      /no systemd here .* Nothing was changed\. If this home folder belongs to a computer with systemd, type the same there.* delete that file, and then type the same again\.$/u,
    );
  }
  expect(world.made()).toEqual(before);
  rmSync(file);
  expect((await world.remove(onLinux)).screen).toContain('fluxd is removed.');
});

test('a file that nobody can say whose it is is in the way too, also a link to nowhere', async () => {
  const world = await removeWorld(installer);
  const file = unitOf(world, world.places.starter);
  writeFileSync(file, 'something else');
  await expect(world.remove(onLinux)).rejects.toThrow('no systemd here');
  rmSync(file);
  symlinkSync('/not/there', file);
  await expect(world.remove(onLinux)).rejects.toThrow('no systemd here');
});

test('the service of another fluxd is not in the way and stays', async () => {
  const world = await removeWorld(installer);
  const file = unitOf(world, join(world.home, 'other/fluxd'));
  const text = readFileSync(file, 'utf8');
  expect((await world.remove(onLinux)).screen).toContain('fluxd is removed.');
  expect(readFileSync(file, 'utf8')).toBe(text);
});

test('on a Mac such a file says nothing', async () => {
  const world = await removeWorld(installer);
  unitOf(world, world.places.starter);
  expect((await world.remove()).screen).toContain('fluxd is removed.');
});
