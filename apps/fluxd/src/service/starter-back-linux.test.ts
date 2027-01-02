import { spawn } from 'node:child_process';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, onTestFinished, test } from 'vitest';

import { type InstalledFluxd, installedFluxd } from '../../test/installed-fluxd.ts';
import { type StandInSystemd, standInSystemd } from '../../test/stand-in-systemd.ts';
import { startOfProcess } from '../update/start-of-process.ts';
import { unitFile } from './unit-file.ts';

// `fluxd update --back` where systemd has the service. `starter-back.test.ts` has all the rest.

let fluxd: InstalledFluxd;
let systemd: StandInSystemd;
beforeEach(async () => {
  // systemd puts something of its own in place of `%h`.
  fluxd = await installedFluxd(undefined, 'a home of 100%h');
  systemd = standInSystemd(join(fluxd.home, 'systemd'), fluxd.home);
  mkdirSync(join(fluxd.home, 'systemd/runs'));
});

const file = (): string => unitFile.pathIn(fluxd.home);
const serviceOf = (starter: string): void => {
  fluxd.script(file(), unitFile.write({ starter, home: fluxd.home, env: {} }));
};
const isLoaded = (state: string, pid: number, path = file()): void => {
  systemd.put('loaded', `ActiveState=${state}\nMainPID=${String(pid)}\nFragmentPath=${path}\n`);
};
const back = async (): Promise<string> => {
  fluxd.inForce('current 3.0.0-rc.2 24.11.0', 'before 3.0.0-rc.1 24.11.0');
  return (await fluxd.run({}, 'update', '--back')).out;
};

const goesOn = 'The service goes on with it in a few seconds.';
const notIts = 'If a fluxd of this program runs, stop it and start it again.';
const anew = `--user try-restart --no-block ${unitFile.unit}`;

test('has its own service start anew with the version it went back to', async () => {
  serviceOf(fluxd.starter);
  isLoaded('active', 77);
  expect(await back()).toContain(goesOn);
  expect(systemd.done()).toEqual([anew]);
  expect(fluxd.asked()).toEqual([]);
});

test.each(['inactive', 'failed'])('one that is %s is not started', async (state) => {
  serviceOf(fluxd.starter);
  isLoaded(state, 0);
  expect(await back()).toContain('The service is stopped. To start it: fluxd service install');
  expect(systemd.done()).toEqual([]);
});

test('one that is down at this moment goes on by itself', async () => {
  serviceOf(fluxd.starter);
  isLoaded('activating', 0);
  expect(await back()).toContain(goesOn);
});

test('goes back also if systemd does not answer, and says what to do', async () => {
  serviceOf(fluxd.starter);
  systemd.put('silent');
  const said = await back();
  expect(said).toContain('fluxd 3.0.0-rc.1 is in force again');
  expect(said).toMatch(/\nsystemd does not answer in this shell, .*: fluxd service install\n$/u);
});

test('leaves a service alone that came from another file, though its own is here', async () => {
  serviceOf(fluxd.starter);
  const other = join(fluxd.home, 'other.service');
  isLoaded('active', 77, other);
  expect(await back()).toContain(notIts);
  expect(systemd.done()).toEqual([]);
  // The same file by another path is its own.
  symlinkSync(file(), other);
  expect(await back()).toContain(goesOn);
});

test.each([
  ['names another starter', () => '/elsewhere/fluxd'],
  ['names one whose path only begins like its own', () => `${fluxd.starter}2`],
])('leaves a service alone that %s', async (_, starter) => {
  serviceOf(starter());
  isLoaded('active', 77);
  expect(await back()).toContain(notIts);
  expect(systemd.done()).toEqual([]);
});

test.each([
  ['stop fluxd first, then type this again.', 77],
  [
    'start the service again, which ends the update: fluxd service install. Then type this again.',
    process.pid,
  ],
])('while an update loads it says to %s', async (says, pid) => {
  serviceOf(fluxd.starter);
  isLoaded('active', pid);
  // This process is the fluxd that has the lock.
  const lock = `.lock-${String(process.pid)}-${String(startOfProcess(process.pid))}`;
  writeFileSync(join(fluxd.program, lock), '');
  const { code, error } = await fluxd.run({}, 'update', '--back');
  expect(code).toBe(1);
  expect(error).toContain(says);
  expect(systemd.done()).toEqual([]);
});

test('finds systemd in a shell that lacks the variable for it', async () => {
  serviceOf(fluxd.starter);
  isLoaded('active', 77);
  const folder = join(fluxd.home, 'systemd/user', String(process.getuid?.()));
  mkdirSync(folder, { recursive: true });
  systemd.put('bus', folder);
  expect(await back()).toContain(goesOn);
  expect(systemd.done()).toEqual([anew]);
});

test('one that is ending is not promised to go on, as somebody may have stopped it', async () => {
  serviceOf(fluxd.starter);
  isLoaded('deactivating', 77);
  const said = await back();
  expect(said).not.toContain(goesOn);
  expect(said).toMatch(/\nThe service is ending at this moment\. .*: fluxd service install\n$/u);
});

// A process that `ps` shows as this version.
const serviceRuns = (version: string): void => {
  const its = join(fluxd.program, 'versions', version, 'fluxd.mjs');
  const child = spawn('/bin/sh', ['-c', 'read -r _', its, 'service', 'run'], {
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  onTestFinished(() => void child.kill('SIGKILL'));
  isLoaded('active', Number(child.pid));
};
const wentBack = ['current 3.0.0-rc.1 24.11.0', 'back 3.0.0-rc.2', 'highest 3.0.0-rc.2'] as const;

test('cut off after the switch, the next one tells the service', async () => {
  serviceOf(fluxd.starter);
  fluxd.inForce(...wentBack);
  serviceRuns('3.0.0-rc.2');
  const { code, out } = await fluxd.run({}, 'update', '--back');
  expect(code).toBe(0);
  expect(out).toBe(
    `fluxd 3.0.0-rc.1 is in force already, but the service still ran another version.\n${goesOn}\n`,
  );
  expect(systemd.done()).toEqual([anew]);
});

test('a service that runs the version in force is left alone', async () => {
  serviceOf(fluxd.starter);
  fluxd.inForce(...wentBack);
  serviceRuns('3.0.0-rc.1');
  expect((await fluxd.run({}, 'update', '--back')).code).toBe(1);
  expect(systemd.done()).toEqual([]);
});
