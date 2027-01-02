// @full-writes
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { refused } from '../../test/install-refused.ts';
import { bundled } from '../../test/install-script.ts';
import { installWorld, version } from '../../test/install-world.ts';
import { looksInstalled } from '../../test/looks-installed.ts';

// What one installation finds of another, and what one leaves that is ended.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

/** An installation that was cut off before its version was in force. */
const cutOff = async () => {
  const world = await installWorld(installer);
  expect((await world.type()).code).toBe(0);
  rmSync(world.places.inForce);
  return world;
};

test('a starter that is not from an installation that was cut off is named', async () => {
  const world = await cutOff();
  const { starter } = world.places;
  writeFileSync(starter, 'mine');
  expect(await refused(world)).toContain(`${starter} is there already and is not from`);
});

test('a version that is not from an installation that was cut off is named', async () => {
  const world = await cutOff();
  const { places } = world;
  rmSync(places.starter);
  const licences = join(places.versions, version, 'licences.txt');
  writeFileSync(licences, 'mine');
  expect(await refused(world)).toContain(`${join(places.versions, version)} is there already`);
  writeFileSync(licences, 'A licence.\n');
  chmodSync(places.versions, 0o770);
  expect(await refused(world)).toContain(`${places.versions} is there already`);
});

test('what is not from an installation that was cut off stays', async () => {
  const world = await cutOff();
  const { places } = world;
  rmSync(places.starter);
  writeFileSync(join(places.program, 'letter'), 'mine');
  expect((await world.type()).code).toBe(0);
  looksInstalled(world);
  expect(readFileSync(join(places.program, 'letter'), 'utf8')).toBe('mine');
});

test('the list keeps what an installation made that was cut off', async () => {
  const world = await installWorld(installer);
  // Late, so that the list is there and `in-force` is not.
  expect((await world.direct({ killAt: 120 })).signal).toBe('SIGKILL');
  expect(existsSync(world.places.inForce)).toBe(false);
  const before = readFileSync(world.places.list, 'utf8');
  expect(before).toContain(`\nfolder ${join(world.home, '.local')}\n`);
  expect((await world.type()).code).toBe(0);
  expect(readFileSync(world.places.list, 'utf8')).toBe(before);
});

test('of several at once one installs, and no other changes anything of it', async () => {
  const world = await installWorld(installer);
  const all = await Promise.all(Array.from({ length: 4 }, () => world.type()));
  for (const { out, error } of all) {
    expect(`${out}${error}`).toMatch(/is installed\.|is installed already|Another installation/u);
  }
  expect((await world.type()).code).toBe(0);
  looksInstalled(world);
});

const shells = ['/bin/sh', '/bin/bash', '/bin/zsh', '/bin/dash'].filter((shell) =>
  existsSync(shell),
);

test.each(
  shells.flatMap((shell) =>
    (['SIGINT', 'SIGTERM', 'SIGHUP'] as const).map((by) => ({ shell, by })),
  ),
)('$shell: after $by the folder for temp files is gone', async ({ shell, by }) => {
  const world = await installWorld(installer);
  const asked = Promise.withResolvers<null>();
  // It never answers, so the installer is in the middle of loading.
  world.github.answer(`/files/v${version}/fluxd.mjs`, () => {
    asked.resolve(null);
  });
  const { child, ended } = world.start({ shell });
  await asked.promise;
  expect(world.left()).toHaveLength(1);
  // As a terminal does it: to all of the group at once.
  process.kill(-Number(child.pid), by);
  await ended;
  expect(world.left()).toEqual([]);
  expect(world.made()).toEqual([]);
});
