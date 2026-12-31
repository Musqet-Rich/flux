import { mkdirSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

import { type InstalledFluxd, installedFluxd } from '../../test/installed-fluxd.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { awakeClock } from '../away/awake-clock.ts';
import { lastAwake } from '../away/last-awake.ts';
import { markNext } from './mark-next.ts';
import { wentBack } from './went-back.ts';

// Whether a start asks with "Always ask", once the operator went back.

const minute = 60_000;
const [before, later] = ['3.0.0-rc.1', '3.0.0-rc.2'];
const now = 1_800_000_000_000;

let fluxd: InstalledFluxd;
let folder: string;
beforeEach(async () => {
  [fluxd, folder] = await Promise.all([installedFluxd(), tempFolder()]);
  lastAwake(folder).write(now - minute);
});

const fileOf = (version: string): string => join(fluxd.program, 'versions', version, 'fluxd.mjs');
const back = async (): Promise<void> => {
  expect((await fluxd.run({}, 'update', '--back')).code).toBe(0);
};
const inForceAt = (seconds: number): void => {
  utimesSync(join(fluxd.program, 'in-force'), seconds, seconds);
};
const markAt = (seconds: number): void => {
  utimesSync(join(folder, 'updating'), seconds, seconds);
};
const isAsked = (version: string): boolean => {
  const went = wentBack(fileOf(version));
  const clock = awakeClock(folder, () => now, undefined, { version, commit: null }, went);
  const asked = clock.asks('ask');
  clock.up();
  return asked !== undefined;
};

test('a fluxd that is told to end after going back leaves a mark for the one before', async () => {
  await back();
  markNext(folder, fileOf(later), () => now);
  expect(isAsked(before)).toBe(false);
  // It counts once, so a crash after that is one.
  expect(isAsked(before)).toBe(true);
});

test('with the mark it notes the time, as a fluxd makes no note in its first ten minutes', async () => {
  lastAwake(folder).write(now - 12 * minute);
  await back();
  markNext(folder, fileOf(later), () => now);
  expect(isAsked(before)).toBe(false);
});

test('a fluxd that is in force itself, or is not installed, leaves none', () => {
  markNext(folder, fileOf(later));
  markNext(folder);
  expect(lastAwake(folder).hasMark()).toBe(false);
  expect(isAsked(later)).toBe(true);
});

test('a mark that cannot be written keeps nobody from ending', async () => {
  await back();
  mkdirSync(join(folder, 'updating.new'));
  markNext(folder, fileOf(later));
  expect(isAsked(before)).toBe(true);
});

test('the mark of the update counts if the later one never came to it', async () => {
  lastAwake(folder).markUpdate(later);
  await back();
  markAt(1000);
  inForceAt(1001);
  expect(isAsked(before)).toBe(false);
  expect(isAsked(before)).toBe(true);
});

test('the mark of a new try that was cut off ahead of its switch is that of a crash', async () => {
  await back();
  lastAwake(folder).markUpdate(later);
  inForceAt(1000);
  markAt(1001);
  expect(isAsked(before)).toBe(true);
});

test('without going back, the mark of another version is that of a crash', () => {
  fluxd.inForce('current 3.0.0-rc.1 24.11.0', 'highest 3.0.0-rc.2');
  lastAwake(folder).markUpdate(later);
  markAt(1);
  expect(isAsked(before)).toBe(true);
});
