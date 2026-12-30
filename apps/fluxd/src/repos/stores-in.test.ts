import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import { reposInside } from './repos-inside.ts';
import { storesIn } from './stores-in.ts';

test('the stores of submodules are found, also under a name with a slash and in another one', async () => {
  const top = await tempFolder();
  const stores = ['a', 'team/b', 'team/b/modules/c'].map((name) => join(top, name));
  for (const store of stores) {
    mkdirSync(join(store, 'objects'), { recursive: true });
    mkdirSync(join(store, 'refs'));
  }
  expect((await storesIn(top)).toSorted()).toEqual(stores);
});

test('without submodules there are none, and what cannot be read is not taken for that', async () => {
  const top = await tempFolder();
  expect(await storesIn(join(top, 'modules'))).toEqual([]);
  writeFileSync(join(top, 'modules'), '');
  await expect(storesIn(join(top, 'modules'))).rejects.toThrow('ENOTDIR');
});

test('looking for repos in a folder has an end', async () => {
  const top = await tempFolder();
  await expect(reposInside(top, 0)).rejects.toThrow('took too long');
  expect(await reposInside(top, Infinity)).toEqual({ repos: [], hasBare: false });
});
