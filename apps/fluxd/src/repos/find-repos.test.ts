import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import { findRepos } from './find-repos.ts';

const withRepos = async (...names: string[]): Promise<string> => {
  const top = await tempFolder();
  for (const name of names) mkdirSync(join(top, name, '.git'), { recursive: true });
  return top;
};

const names = (folders: readonly string[]): string[] =>
  folders.map((folder) => folder.split('/').at(-1) ?? '');

test('in the home of a Mac no folder is opened that it would ask the person about', async () => {
  const home = await withRepos('Documents/private', 'code/web');
  const asMac = { home, platform: 'darwin' } as const;
  expect(names((await findRepos({ ...asMac, top: home })).folders)).toEqual(['web']);
  const chosen = await findRepos({ ...asMac, top: join(home, 'Documents') });
  expect(names(chosen.folders)).toEqual(['private']);
  const elsewhere = await findRepos({ home, platform: 'linux', top: home });
  expect(names(elsewhere.folders)).toEqual(['private', 'web']);
});

test('it says so if it took too long to look at all', async () => {
  const top = await withRepos('one');
  let time = 0;
  const now = (): number => (time += 4000);
  expect(await findRepos({ top, home: '/home', now })).toEqual({ folders: [], isCut: true });
});

test('it does not go down for ever', async () => {
  const top = await withRepos('a/b/c/near', 'a/b/c/d/far');
  expect(names((await findRepos({ top, home: '/home' })).folders)).toEqual(['near']);
});
