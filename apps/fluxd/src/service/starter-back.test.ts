import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

import type { InstalledFluxd } from '../../test/installed-fluxd.ts';
import { installedFluxd } from '../../test/installed-fluxd.ts';
import { startOfProcess } from '../update/start-of-process.ts';
import { serviceFile } from './service-file.ts';

// `fluxd update --back`, which the starter does by itself.

let fluxd: InstalledFluxd;
beforeEach(async () => {
  fluxd = await installedFluxd();
});

const ofVersion = (version: string): string =>
  join(fluxd.program, 'versions', version, 'fluxd.mjs');

test('goes back without any Node, keeps the lines it does not know, and only once', async () => {
  fluxd.inForce(
    'current 3.0.0-rc.2 26.0.0',
    'later something new',
    'before 3.0.0-rc.1 24.11.0',
    'highest 3.0.0-rc.2',
  );
  const back = await fluxd.run({ PATH: '/none' }, 'update', '--back');
  expect(back).toMatchObject({ code: 0, error: '' });
  expect(back.out).toMatch(
    /^fluxd 3\.0\.0-rc\.1 is in force again, in place of 3\.0\.0-rc\.2\.\nfluxd 3\.0\.0-rc\.1 did not say what becomes of the data\. .*\nIf a fluxd of this program runs, stop it and start it again\.\n$/u,
  );
  const now =
    'current 3.0.0-rc.1 24.11.0\nback 3.0.0-rc.2\nlater something new\nhighest 3.0.0-rc.2\n';
  expect(fluxd.read(join(fluxd.program, 'in-force'))).toBe(now);
  const again = await fluxd.run({ PATH: '/none' }, 'update', '--back');
  expect(again).toMatchObject({ code: 1, out: '' });
  expect(again.error).toBe(
    'fluxd: 3.0.0-rc.1 is in force, and it was gone back to from 3.0.0-rc.2 already, so nothing was changed. If the other one still runs, stop it and start fluxd again. To go on to a newer version: fluxd update\n',
  );
  expect(fluxd.read(join(fluxd.program, 'in-force'))).toBe(now);
  expect(fluxd.asked()).toEqual([]);
});

test('goes back also if the version in force has no files, or cannot be read', async () => {
  rmSync(join(fluxd.program, 'versions/3.0.0-rc.2'), { recursive: true });
  expect((await fluxd.run({}, 'update', '--back')).code).toBe(0);
  fluxd.inForce('current what', 'before 3.0.0-rc.1 24.11.0');
  const { out } = await fluxd.run({}, 'update', '--back');
  expect(out).toMatch(/^fluxd 3\.0\.0-rc\.1 is in force again\.\n/u);
});

test('says only which version it went back from last', async () => {
  fluxd.inForce(
    'current 3.0.0-rc.2 24.11.0',
    'before 3.0.0-rc.1 24.11.0',
    'back 3.0.0-rc.0',
    'highest 3.0.0-rc.2',
  );
  expect((await fluxd.run({}, 'update', '--back')).code).toBe(0);
  expect(fluxd.read(join(fluxd.program, 'in-force'))).toBe(
    'current 3.0.0-rc.1 24.11.0\nback 3.0.0-rc.2\nhighest 3.0.0-rc.2\n',
  );
});

test('does not go back to files that are gone, nor for an agent', async () => {
  const before = fluxd.read(join(fluxd.program, 'in-force'));
  const agents = await Promise.all(
    ['FLUXD_SESSION', 'FLUX_SESSION'].map((name) =>
      fluxd.run({ [name]: 'one' }, 'update', '--back'),
    ),
  );
  expect(agents.map(({ code }) => code)).toEqual([1, 1]);
  expect(agents[1]?.error).toContain('an agent cannot');
  rmSync(ofVersion('3.0.0-rc.1'));
  const gone = await fluxd.run({}, 'update', '--back');
  expect(gone.code).toBe(1);
  expect(gone.error).toContain('version 3.0.0-rc.1 is not there any more');
  expect(fluxd.read(join(fluxd.program, 'in-force'))).toBe(before);
});

test('says that nothing was changed if it cannot write', async () => {
  mkdirSync(join(fluxd.program, 'in-force.new'));
  const { code, error } = await fluxd.run({}, 'update', '--back');
  expect(code).toBe(1);
  expect(error).toContain('could not be written, so nothing was changed');
  expect(fluxd.read(join(fluxd.program, 'in-force'))).toContain('current 3.0.0-rc.2 ');
});

test('a write that fails on the way changes nothing, and leaves nothing behind', () => {
  const [file, left] = ['in-force', 'in-force.new'].map((name) => join(fluxd.program, name));
  const before = fluxd.read(String(file));
  // From an earlier try, so that the file can be opened and only the writing fails.
  writeFileSync(String(left), 'old');
  const line = `trap '' XFSZ; ulimit -f 0; exec '${fluxd.starter}' update --back`;
  const { status, stdout, stderr } = spawnSync('/bin/sh', ['-c', line], {
    encoding: 'utf8',
    env: { HOME: fluxd.home },
  });
  expect({ status, stdout }).toEqual({ status: 1, stdout: '' });
  expect(stderr).toContain('could not be written, so nothing was changed');
  expect(fluxd.read(String(file))).toBe(before);
  expect(existsSync(String(left))).toBe(false);
});

const service = `gui/${String(process.getuid?.())}/${serviceFile.label}`;
const runs = 'x = {\n\tstate = running\n\tpid = 77\n}\n';
const isLoaded = (text: string): void => {
  writeFileSync(join(fluxd.home, 'launchd/loaded'), text);
};
const serviceOf = (starter: string): void => {
  const settings = { starter, home: fluxd.home, env: {} };
  fluxd.script(serviceFile.pathIn(fluxd.home), serviceFile.write(settings));
};
const back = async (): Promise<string> => {
  fluxd.inForce('current 3.0.0-rc.2 24.11.0', 'before 3.0.0-rc.1 24.11.0');
  return (await fluxd.run({}, 'update', '--back')).out;
};

test('has its own service go on with the version it went back to', async () => {
  serviceOf(fluxd.starter);
  expect(await back()).toContain('The service is stopped. To start it: fluxd service install');
  isLoaded(runs);
  expect(await back()).toContain('The service goes on with it in a few seconds.');
  expect(fluxd.asked().at(-1)).toBe(`kill SIGTERM ${service}`);
});

test('leaves a service alone that came from another file, though its own is here', async () => {
  serviceOf(fluxd.starter);
  const other = join(fluxd.home, 'other.plist');
  isLoaded(runs.replace('\tpid', `\tpath = ${other}\n\tpid`));
  expect(await back()).toContain('If a fluxd of this program runs, stop it and start it again.');
  expect(fluxd.asked()).toEqual([`print ${service}`]);
  // The same file by another path is its own.
  symlinkSync(serviceFile.pathIn(fluxd.home), other);
  expect(await back()).toContain('The service goes on with it in a few seconds.');
});

test('says so if the service could not be told to end, unless it is down anyway', async () => {
  serviceOf(fluxd.starter);
  writeFileSync(join(fluxd.home, 'launchd/no-kill'), '');
  isLoaded(runs);
  expect(await back()).toContain('could not be told to end, so it still runs the other version');
  isLoaded('x = {\n\tstate = spawn scheduled\n}\n');
  expect(await back()).toContain('The service goes on with it in a few seconds.');
});

test.each([
  ['names another starter', () => '/elsewhere/fluxd'],
  ['names one whose path only begins or ends like its own', () => `${fluxd.starter}2`],
])('leaves a service alone that %s', async (_, starter) => {
  serviceOf(starter());
  isLoaded(runs);
  expect(await back()).toContain('If a fluxd of this program runs, stop it and start it again.');
  expect(fluxd.asked()).toEqual([]);
});

const busy =
  'fluxd: an update or another way back is under way, so nothing was changed. Loading an update can take up to 15 minutes. Wait for it, or ';

test.each([
  ['stop fluxd first, then type this again.', 'typed by a person', 77],
  // launchd starts it again whenever it ends, and this stops it too.
  [
    'start the service again, which ends the update: fluxd service install. Then type this again.',
    'the service',
    process.pid,
  ],
])('while an update loads it says to %s', async (says, _, pid) => {
  serviceOf(fluxd.starter);
  isLoaded(`x = {\n\tstate = running\n\tpid = ${String(pid)}\n}\n`);
  // This process is the fluxd that has the lock.
  const lock = `.lock-${String(process.pid)}-${String(startOfProcess(process.pid))}`;
  writeFileSync(join(fluxd.program, lock), '');
  const before = fluxd.read(join(fluxd.program, 'in-force'));
  const { code, out, error } = await fluxd.run({}, 'update', '--back');
  expect({ code, out, error }).toEqual({ code: 1, out: '', error: `${busy}${says}\n` });
  expect(fluxd.read(join(fluxd.program, 'in-force'))).toBe(before);
  // Once that fluxd has ended, its lock counts no longer.
  rmSync(join(fluxd.program, lock));
  writeFileSync(join(fluxd.program, lock.replace(/_\d+$/u, '_1970')), '');
  expect((await fluxd.run({}, 'update', '--back')).code).toBe(0);
});
