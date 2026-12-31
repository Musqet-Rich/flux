import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import { inForce } from './in-force.ts';
import { installedProgram } from './installed-program.ts';

const one = { version: '3.0.0-rc.2', node: '24.11.0' };

test.each([
  ['', {}],
  ['current 3.0.0-rc.2 24.11.0\n', { current: one }],
  ['later what\nbefore 3.0.0-rc.2 24.11.0', { before: one }],
  ['  current   3.0.0-rc.2\t24.11.0 more\nhighest 3.1.0', { current: one, highest: '3.1.0' }],
  ['current 3.0.0-rc.2', {}],
  ['current 3.0.0-dev.0 24.11.0', {}],
  ['current ../3 24.11.0', {}],
  ['current 3.0.0-rc.2 24.11', {}],
  ['highest', {}],
  ['back 3.0.0-rc.2\n', { back: '3.0.0-rc.2' }],
])('%j', (text, says) => {
  expect(inForce.read(text)).toEqual(says);
});

test('a version knows the program it is installed in, and a build from a checkout has none', async () => {
  const folder = await tempFolder();
  const file = join(folder, 'versions', '3.0.0-rc.2', 'fluxd.mjs');
  expect(installedProgram(file)).toBeUndefined();
  mkdirSync(join(folder, 'versions'));
  writeFileSync(join(folder, 'fluxd'), '');
  expect(installedProgram(file)).toBeUndefined();
  writeFileSync(join(folder, 'in-force'), 'current 3.0.0-rc.2 24.11.0\n');
  expect(installedProgram(file)).toEqual({
    folder,
    starter: join(folder, 'fluxd'),
    inForce: { current: one },
  });
  expect(installedProgram(join(folder, 'dist', 'fluxd.mjs'))).toBeUndefined();
});

test.each([
  ['', 'current 3.0.0-rc.2 24.11.0\nhighest 3.0.0-rc.2\n'],
  [
    'highest 3.0.0-rc.1\nback 3.0.0-rc.1\n later  what \n\nbefore 3.0.0-rc.1 24.11.0\ncurrent x',
    'current 3.0.0-rc.2 24.11.0\nhighest 3.0.0-rc.2\n later  what \n',
  ],
  [
    'currently 1\nbeforehand 2',
    'current 3.0.0-rc.2 24.11.0\nhighest 3.0.0-rc.2\ncurrently 1\nbeforehand 2\n',
  ],
])('written anew, %j keeps the lines that it does not know', (text, after) => {
  expect(inForce.change(text, { current: one, highest: '3.0.0-rc.2' })).toBe(after);
});

test('what is written is read as the same', () => {
  const all = {
    current: one,
    before: { version: '3.0.0-rc.1', node: '24.12.0' },
    highest: '3.1.0',
  };
  expect(inForce.read(inForce.change('', all))).toEqual(all);
});
