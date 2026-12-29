import { expect, test } from 'vitest';

import { reposFolder } from './repos-folder.ts';

test('the repos are in the home folder, or where FLUXD_REPOS says', () => {
  const said: string[] = [];
  const folder = (env: NodeJS.ProcessEnv): string =>
    reposFolder(env, '/home', (sentence) => {
      said.push(sentence);
    });
  expect(folder({})).toBe('/home');
  expect(folder({ FLUXD_REPOS: '' })).toBe('/home');
  expect(folder({ FLUXD_REPOS: '/home/code' })).toBe('/home/code');
  expect(said).toEqual([]);
  expect(folder({ FLUXD_REPOS: 'code' })).toBe('/home');
  expect(said).toHaveLength(1);
});
