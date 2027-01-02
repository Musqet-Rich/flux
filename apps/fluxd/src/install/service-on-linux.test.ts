// @full-writes
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { boxedWorld } from '../../test/boxed-world.ts';
import { refused } from '../../test/install-refused.ts';
import { bundled } from '../../test/install-script.ts';
import { type InstallWorld, installWorld, version } from '../../test/install-world.ts';
import { looksInstalled } from '../../test/looks-installed.ts';
import { type StandInSystemd, standInSystemd } from '../../test/stand-in-systemd.ts';
import { unitFile } from '../service/unit-file.ts';

// The line that installs, on Linux with systemd. That is a stand-in, and the program that is published only notes what
// it is asked to do. Without systemd it is as in `install.test.ts`.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

const systemdOf = ({ home }: InstallWorld): StandInSystemd =>
  standInSystemd(join(dirname(home), 'systemd'), home);
const howWith = ({ programs: systemd }: StandInSystemd) =>
  ({ platform: 'linux', uid: 501, systemd }) as const;

const serviceOf = (world: InstallWorld, data: string): string => {
  const file = unitFile.pathIn(world.home);
  mkdirSync(dirname(file), { recursive: true });
  const env = { PATH: world.path, FLUXD_DATA: data };
  writeFileSync(file, unitFile.write({ starter: world.places.starter, home: world.home, env }));
  return file;
};
const running = (file: string): string => `ActiveState=active\nMainPID=77\nFragmentPath=${file}\n`;

test('it has fluxd make itself a service, and the same line says later how that does', async () => {
  const world = await installWorld(installer);
  const here = systemdOf(world);
  const how = howWith(here);
  const first = await world.type(how);
  expect(first).toMatchObject({ code: 0, error: '' });
  expect(first.out).toContain(`fluxd ${version} is installed and runs as a service.\n`);
  looksInstalled(world);
  expect(world.asked()).toEqual(['service install stdin:0']);
  const file = unitFile.pathIn(world.home);
  expect(readFileSync(world.places.list, 'utf8')).toContain(`\nservice ${file}\n`);
  expect(await refused(world, how)).toContain('It does not run as a service.');
  here.put('loaded', running(serviceOf(world, world.data)));
  const again = await world.type(how);
  expect(again.code).toBe(0);
  expect(again.out).toContain('How it does: fluxd service status');
});

test('a service that is still there says which data folder is looked at, also if systemd is silent', async () => {
  const world = await boxedWorld(installer);
  const here = systemdOf(world);
  serviceOf(world, world.data);
  here.put('silent');
  const env = { HOME: world.home };
  expect(await refused(world, { ...howWith(here), env })).toContain(
    `There is a box in ${world.data} already.`,
  );
});

test('a systemd that does not answer keeps nobody from having the program', async () => {
  const world = await installWorld(installer);
  const here = systemdOf(world);
  here.put('silent');
  world.refuse();
  const { code, out } = await world.type(howWith(here));
  expect(code).toBe(1);
  expect(out).toContain('is installed, but it does not run as a service.');
  expect(out).toContain('To try again: fluxd service install');
  looksInstalled(world);
});

test('--set-aside says how to end the service first', async () => {
  const world = await boxedWorld(installer);
  const here = systemdOf(world);
  here.put('loaded', running(serviceOf(world, world.data)));
  expect(await refused(world, { ...howWith(here), args: ['--set-aside'] })).toContain(
    `type the same line again: systemctl --user stop ${unitFile.unit}\n`,
  );
});
