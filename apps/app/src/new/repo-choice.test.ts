import { expect, test } from 'vitest';

import { repoChoice } from './repo-choice.ts';

const { readAddress, nameAmong, meant, isSame } = repoChoice;

test.each([
  ['https://example.com/team/web', 'example.com/team/web'],
  ['https://me:made-up-token@example.com/team/web.git', 'example.com/team/web'], // secrets-allow: made up
  ['https://example.com/team/web?token=made-up-token#top', 'example.com/team/web'],
  ['git@example.com:team/web.git', 'example.com/team/web'],
  ['ssh://git@example.com:2222/team/web', 'example.com/team/web'],
  // As it stands for a page of the repo.
  ['https://github.com/team/web/tree/main/src', 'github.com/team/web'],
  ['github.com/team/web/pull/12', 'github.com/team/web'],
  // As it stands in the address line of a browser, or is told to somebody.
  ['  example.com/team/web/ ', 'example.com/team/web'],
])('of the address %s only the name is left', (address, name) => {
  expect(readAddress(address)).toBe(name);
});

test.each([
  '',
  'web',
  'team/web',
  '/work/web',
  '~/web',
  'https://example.com',
  '../web',
  'C:\\web',
])('%s is no address of a repo', (text) => {
  expect(readAddress(text)).toBeUndefined();
});

test('two that end the same are told apart by their full names', () => {
  const all = ['example.com/team/web', 'example.com/friends/Web', 'example.com/team/shop'].map(
    (remote) => ({ repo: { remote }, folder: `/work/${remote}` }),
  );
  expect(all.map(({ repo }) => nameAmong(repo, all))).toEqual([
    'example.com/team/web',
    'example.com/friends/Web',
    'shop',
  ]);
  expect(nameAmong({ box: 'one', folder: '/work/own/' }, all)).toBe('own');
});

test('a repo is the same on every box by its remote, and by its folder only on its own', () => {
  expect(isSame({ remote: 'example.com/a/b' }, { remote: 'example.com/A/b' })).toBe(true);
  const folder = { box: 'one', folder: '/work/own' };
  expect(isSame(folder, { ...folder })).toBe(true);
  expect(isSame(folder, { ...folder, box: 'two' })).toBe(false);
  expect(meant({ is: 'listed', repo: folder }, 'one')).toBe(folder);
  expect(meant({ is: 'listed', repo: folder }, 'two')).toBeUndefined();
  expect(meant({ is: 'listed', repo: { remote: 'example.com/a/b' } }, 'two')).toEqual({
    remote: 'example.com/a/b',
  });
});
