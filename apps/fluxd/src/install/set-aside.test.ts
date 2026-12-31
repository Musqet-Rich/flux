// @full-writes
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, onTestFinished, test } from 'vitest';

import { boxedWorld } from '../../test/boxed-world.ts';
import { refused } from '../../test/install-refused.ts';
import { bundled } from '../../test/install-script.ts';
import { type InstallWorld, version } from '../../test/install-world.ts';
import { looksInstalled } from '../../test/looks-installed.ts';
import { programLock } from '../update/program-lock.ts';

// `--set-aside` where something is in its way. What moves the box is the real fluxd.

let [installer, fluxd] = ['', ''];
beforeAll(async () => {
  [installer, fluxd] = await Promise.all([
    bundled('test/install-entry.ts', version),
    bundled('src/index.ts', version),
  ]);
});

const boxed = (files?: Readonly<Record<string, string>>): Promise<InstallWorld> =>
  boxedWorld(installer, fluxd, files);

test('no box is set aside while another installation is under way, nor where there is no ps', async () => {
  const world = await boxed();
  writeFileSync(join(world.data, 'fluxd.lock'), '');
  const names = readdirSync(world.data);
  const args = ['--set-aside'];
  expect(await refused(world, { args, isWithoutPs: true })).toContain('"ps" does not work here');
  expect(world.github.asked).toEqual([]);

  mkdirSync(world.places.program, { recursive: true, mode: 0o700 });
  const letGo = programLock(world.places.program);
  onTestFinished(() => letGo?.());
  expect(await refused(world, { args })).toContain('Another installation or an update is under');
  expect(readdirSync(world.data)).toEqual(names);
});

// All of the box is beside it, and only the word that the move is over was not written any more.
test('a move that was cut off at its very end is no reason to stop', async () => {
  const world = await boxed({ key: '', 'members.db': '', 'data-format': '' });
  const aside = `${world.data}.aside-1`;
  mkdirSync(aside, { mode: 0o700 });
  writeFileSync(join(aside, 'key'), 'x');
  writeFileSync(join(world.data, 'fluxd.lock'), '');
  writeFileSync(join(world.data, 'moving'), 'x');
  expect(await refused(world)).toContain('moving is damaged');
  writeFileSync(join(world.data, 'moving'), '{"out":".fluxd.aside-1"}');
  expect(await refused(world)).toMatch(/install\.sh \| sh -s -- --set-aside\n$/u);
  const ran = await world.type({ args: ['--set-aside'] });
  expect(ran.code).toBe(0);
  expect(ran.out).toContain('There is no other box in');
  looksInstalled(world);
  expect(readdirSync(world.data)).toEqual(['fluxd.lock']);
  expect(readdirSync(aside)).toEqual(['key']);
});
