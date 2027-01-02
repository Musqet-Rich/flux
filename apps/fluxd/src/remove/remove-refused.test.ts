import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { removeWorld } from '../../test/remove-world.ts';
import { toRemoveThere } from '../../test/to-remove-there.ts';
import { runsWith } from '../../test/runs-with.ts';

// What `fluxd remove` leaves as it is, though it looks much like what it takes away.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

test('a program of this fluxd that runs outside of the service is in the way', async () => {
  const world = await removeWorld(installer);
  // On whichever data folder, so only its command line says it.
  const pid = await runsWith(join(world.places.versions, version, 'fluxd.mjs'));
  const before = world.made();
  await expect(world.remove()).rejects.toThrow(
    `a program uses the folder of this fluxd outside of its service: process ${String(pid)} (node). Nothing was changed.`,
  );
  expect(world.made()).toEqual(before);
});

test('a fluxd that is in another place does not remove the one that is installed', async () => {
  const [world, other] = await Promise.all([removeWorld(installer), removeWorld(installer)]);
  const { program } = toRemoveThere(other, () => {});
  await expect(world.remove({ program })).rejects.toThrow('was not put there by an installer');
  expect(existsSync(world.places.inForce)).toBe(true);
});

test('of what looks like a cut-off update only a folder goes, and no link is followed', async () => {
  const world = await removeWorld(installer);
  const { versions } = world.places;
  const elsewhere = join(world.home, 'elsewhere');
  mkdirSync(elsewhere);
  writeFileSync(join(elsewhere, 'letter'), 'mine');
  const [folder, link, file] = ['a', 'b', 'c'].map((one) =>
    join(versions, `.new-${one.repeat(6)}`),
  ) as [string, string, string];
  mkdirSync(folder);
  // One in it is only taken away as a link too.
  symlinkSync(elsewhere, join(folder, 'inner'));
  symlinkSync(elsewhere, link);
  writeFileSync(file, 'mine');
  const { code, screen } = await world.remove();
  expect(code).toBe(1);
  expect(readdirSync(versions).toSorted()).toEqual([basename(link), basename(file)]);
  for (const path of [link, file]) expect(screen).toContain(`  ${path}\n`);
  expect(readFileSync(join(elsewhere, 'letter'), 'utf8')).toBe('mine');
});

test('a folder that has the name of another version than what is in it stays', async () => {
  const world = await removeWorld(installer);
  const { versions } = world.places;
  const copy = join(versions, '3.0.0-rc.9');
  cpSync(join(versions, version), copy, { recursive: true });
  const { code, screen } = await world.remove();
  expect(code).toBe(1);
  expect(screen).toContain(`  ${copy}\n`);
  expect(existsSync(join(copy, 'fluxd.mjs'))).toBe(true);
  expect(existsSync(join(versions, version))).toBe(false);
});
