// @full-writes
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, onTestFinished, test } from 'vitest';

import { boxedWorld } from '../../test/boxed-world.ts';
import { refused } from '../../test/install-refused.ts';
import { bundled } from '../../test/install-script.ts';
import { installWorld, version } from '../../test/install-world.ts';
import { looksInstalled } from '../../test/looks-installed.ts';
import { serviceLeft } from '../../test/service-left.ts';
import { holdFolder } from '../hold-folder.ts';

// A Mac whose service is not there though fluxd is, or is still there though fluxd is gone. The program that
// is published only notes what it is asked to do, so nothing here asks the real launchd.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

const platform = 'darwin';
const toEnd = 'launchctl bootout gui/501/me.fluxagent.fluxd';
const ending = 'That ends the turns that run now, and can take half a minute. Wait until then.\n';
const here = { platform, uid: 501 } as const;

test('installed without its service: the same line says so, until it has one', async () => {
  const world = await installWorld(installer);
  world.refuse();
  expect((await world.type(here)).code).toBe(1);
  expect(await refused(world, here))
    .toBe(`fluxd ${version} is installed already. Nothing was changed.
It does not run as a service. To have that: fluxd service install
Then, to let in your browser: fluxd pair
`);
  const service = serviceLeft(world);
  const again = await world.type(here);
  expect(again).toMatchObject({ code: 0, error: '' });
  expect(again.out).toContain('How it does: fluxd service status');
  service.end();
});

test('a service that has ended, or is of another fluxd, is not its own', async () => {
  const world = await installWorld(installer);
  world.refuse();
  expect((await world.type(here)).code).toBe(1);
  serviceLeft(world).end();
  expect(await refused(world, here)).toContain('fluxd service install');
  serviceLeft(world, {}, '/nowhere/fluxd');
  expect(await refused(world, here)).toContain('fluxd service install');
});

test('--keep-box gives it its service, also before it ever had a box', async () => {
  const world = await installWorld(installer);
  await world.type(here);
  expect(await refused(world, here)).toContain('It does not run as a service.');
  expect((await world.type({ ...here, args: ['--keep-box'] })).code).toBe(0);
  expect(world.asked()).toEqual(['service install stdin:0', 'service install stdin:0']);
});

// The box of the service is not in the folder that this terminal would have.
const elsewhere = async (starter?: string) => {
  const world = await boxedWorld(installer);
  const data = join(world.home, 'my data');
  renameSync(world.data, data);
  return { world, data, service: serviceLeft(world, { FLUXD_DATA: data }, starter) };
};

test('a service that is still there says which data folder is looked at', async () => {
  const { world, data } = await elsewhere();
  expect(await refused(world, here)).toContain(`There is a box in ${data} already.`);
  // What is set in this terminal comes first, as it does for the service.
  const FLUXD_DATA = join(world.home, 'another');
  mkdirSync(FLUXD_DATA);
  writeFileSync(join(FLUXD_DATA, 'letter'), 'x');
  expect(await refused(world, { ...here, env: { FLUXD_DATA } })).toContain(
    `${FLUXD_DATA} has other files in it`,
  );
});

test('the file of a service of another fluxd says nothing about this one', async () => {
  const { world, data } = await elsewhere('/nowhere/fluxd');
  const { code, out } = await world.type(here);
  expect(code).toBe(0);
  expect(out).not.toContain(data);
});

test('--keep-box goes on with a box that its own service has', async () => {
  const { world, data } = await elsewhere();
  onTestFinished(holdFolder(data));
  expect(await world.type({ ...here, args: ['--keep-box'] })).toMatchObject({ code: 0, error: '' });
  looksInstalled(world);
  expect(world.asked()).toEqual(['service install stdin:0']);
});

// It says for which data folder it was asked.
const telling = (log: string): string => `
import { appendFileSync } from 'node:fs';
if (process.argv[2] === '--version') console.log('fluxd ${version}, commit x');
else appendFileSync(${JSON.stringify(log)}, process.argv.slice(2).join(' ') + ' ' + process.env.FLUXD_DATA + '\\n');
`;

test('--set-aside says how to end its service first, and then moves the box of that', async () => {
  const { world, data, service } = await elsewhere();
  const log = join(world.home, '..', 'data');
  world.publish(version, telling(log));
  const letGo = holdFolder(data);
  const args = ['--set-aside'];
  expect(await refused(world, { ...here, args })).toBe(
    `The service of fluxd is running on ${data}. Nothing was changed. End it first, and then type the same line again: ${toEnd}\n${ending}`,
  );
  expect(world.github.asked).toEqual([]);
  letGo();
  service.end();
  expect((await world.type({ ...here, args })).code).toBe(0);
  // The service keeps its folder by itself.
  expect(readFileSync(log, 'utf8')).toBe(`data aside ${data}\nservice install undefined\n`);
});

test('a damaged program is not moved away under its service', async () => {
  const world = await installWorld(installer);
  await world.type(here);
  const service = serviceLeft(world);
  const { program, versions, list } = world.places;
  // From no installer, so none mends it.
  rmSync(list);
  writeFileSync(join(versions, version, 'licences.txt'), 'changed');
  const mv = `  mv '${program}' '${program}.damaged'\n`;
  expect(await refused(world, here)).toContain(`that is not older:\n  ${toEnd}\n${mv}${ending}`);
  service.end();
  expect(await refused(world, here)).toContain(`that is not older:\n${mv}`);
});
