import { symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { boxThere } from '../src/remove/box-there.ts';
import { onlyTemp } from './only-temp.ts';
import { tempFolder } from './temp-folder.ts';

// What `only-temp.ts` takes for the temp folder, and for a module that it knows.

const { into, intoSource, sorry } = onlyTemp;

test('wherever a link leads, and not the temp folder itself', async () => {
  const folder = await tempFolder();
  const link = join(folder, 'link');
  symlinkSync('/usr', link);
  for (const path of [link, join(link, 'x', 'y'), join(folder, '../..'), tmpdir()]) {
    expect(() => boxThere(path)).toThrow(sorry);
  }
  expect(boxThere(join(folder, 'x', 'y')).isThere).toBe(false);
});

test('a module in which its place is not found is an error, and a text without any stays', () => {
  expect(() => intoSource('const other = 1;', '/fluxd/src/remove/box-there.ts')).toThrow(
    'no boxThere in',
  );
  expect(into('const other = 1;')).toBe('const other = 1;');
});
