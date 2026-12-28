import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';

import { dataFolder } from './data-folder.ts';

const home = resolve('/home/operator');

test('is ~/.fluxd by default', () => {
  expect(dataFolder({}, home)).toBe(join(home, '.fluxd'));
});

test('is FLUXD_DATA when set, made absolute', () => {
  expect(dataFolder({ FLUXD_DATA: resolve('/data/fluxd') }, home)).toBe(resolve('/data/fluxd'));
  expect(dataFolder({ FLUXD_DATA: 'here' }, home)).toBe(resolve('here'));
});

test('an empty FLUXD_DATA is the default, not the current directory', () => {
  expect(dataFolder({ FLUXD_DATA: '' }, home)).toBe(join(home, '.fluxd'));
});
