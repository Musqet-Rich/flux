// @full-writes
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

import { tempFolder } from '../test/temp-folder.ts';
import { installedMark } from './installed-mark.ts';
import { openDataFolder } from './open-data-folder.ts';
import { startBox } from './start-box.ts';
import { StartError } from './start-error.ts';

let home = '';
let data = '';
let program = '';
beforeEach(async () => {
  home = await tempFolder();
  data = join(home, 'data');
  program = join(home, 'program');
  mkdirSync(program);
  writeFileSync(join(program, 'fluxd'), '');
  writeFileSync(join(program, 'in-force'), 'current 3.0.0-rc.1 24.11.0\n');
});

const env = (): NodeJS.ProcessEnv => ({ FLUXD_DATA: data, FLUXD_RELAY: 'http://127.0.0.1:9' });
const nothing = (): void => {};
const run = async (): Promise<void> => {
  const box = await startBox({ env: env(), home, warn: nothing, fault: nothing });
  await box.close();
};
// As the start of an installed one does, whose program is this file.
const runInstalled = async (): Promise<void> => {
  await run();
  installedMark.write(data, join(program, 'versions', '3.0.0-rc.1', 'fluxd.mjs'));
};

test('a build from a checkout does not open what an installed fluxd uses', async () => {
  await runInstalled();
  expect(readFileSync(join(data, 'installed'), 'utf8')).toBe(`${program}\n`);
  expect(() => openDataFolder(env(), home)).toThrow(StartError);
  await expect(run()).rejects.toThrow(
    /is the data of the installed fluxd, and this one is a build from a checkout\. Set FLUXD_DATA to another folder\.$/u,
  );
});

test('and does once that is not installed any more', async () => {
  await runInstalled();
  writeFileSync(join(data, 'installed'), `${join(home, 'gone')}\n`);
  await expect(run()).resolves.toBeUndefined();
});

test('one that no installed fluxd has had is anybody’s, and a build leaves no mark', async () => {
  await run();
  await run();
  expect(() => readFileSync(join(data, 'installed'))).toThrow('ENOENT');
});

test('nor is it refused to the installed one itself, whatever version that says it is', async () => {
  await runInstalled();
  const own = join(program, 'versions', '3.0.0-rc.1', 'fluxd.mjs');
  expect(() => {
    installedMark.refuse(data, 'dev', own);
  }).not.toThrow();
});

test.each(['3.0.0-rc.1', '3.0.0'])('%s opens it, whatever the mark says', async (version) => {
  await runInstalled();
  expect(() => {
    installedMark.refuse(data, version);
  }).not.toThrow();
});

test.each(['3.0.0-dev', '3.0.0-dev.0', ''])('%j does not', async (version) => {
  await runInstalled();
  expect(() => {
    installedMark.refuse(data, version);
  }).toThrow(StartError);
});

test('a start that was cut off right after the mark is begun anew', () => {
  mkdirSync(data);
  writeFileSync(join(data, 'installed'), '/gone\n');
  writeFileSync(join(data, 'installed.new'), '');
  expect(openDataFolder(env(), home)).toContain('data');
});

test('the mark stays with the folder when its box is set aside', async () => {
  const { whatStays } = await import('./aside/what-stays.ts');
  await runInstalled();
  expect(whatStays.ofBox(data)).not.toContain('installed');
  expect(whatStays.ofBox(data)).toContain('key');
});
