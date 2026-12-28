import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';

import { dataFolder } from './data-folder.ts';
import { V2FolderError } from './v2-folder-error.ts';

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

test.each(['.flux', '.flux/', '.flux/../.flux', './/.flux/.', '.FLUX', '.flux/inner', '.Flux/a/b'])(
  "refuses V2's folder, written as ~/%s",
  (written) => {
    expect(() => dataFolder({ FLUXD_DATA: `${home}/${written}` }, home)).toThrow(V2FolderError);
  },
);

test.each(['.fluxd', '.flux-other', '.flux3', 'work/.flux'])(
  "takes ~/%s, which is not V2's folder",
  (written) => {
    expect(dataFolder({ FLUXD_DATA: join(home, written) }, home)).toBe(join(home, written));
  },
);
