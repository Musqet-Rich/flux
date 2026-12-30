import type { BoxRepo } from '@flux/protocol';
import { expect, test } from 'vitest';

import { pickRepo } from './pick-repo.ts';

const known = (remote: string | null, folder: string): BoxRepo => ({
  repo: remote === null ? { remote, box: 'box', folder } : { remote, box: null, folder: null },
  folder,
  branch: 'main',
});
const web = known('example.com/team/web', '/code/web');
const inside = known('git.local/web', '/code/inside');
const notes = known(null, '/code/notes');
const repos = [web, inside, notes];
const named = (remote: string): BoxRepo['repo'] => ({ remote, box: null, folder: null });

test('a whole name is that one, also if others end in it', () => {
  const copy = known('mirror.example/example.com/team/web', '/code/mirror');
  const wanted = named('example.com/team/web');
  expect(pickRepo([copy, web], 'example.com/team/web', wanted)).toEqual({ is: 'here', one: web });
  expect(pickRepo([copy], 'example.com/team/web', wanted)).toMatchObject({ is: 'elsewhere' });
});

test('a name without a host is looked for here and nowhere else', () => {
  const wanted = named('team/web');
  expect(pickRepo(repos, ' team/web ', wanted)).toEqual({ is: 'here', one: web });
  expect(pickRepo([inside], 'team/web', wanted)).toEqual({ is: 'none', near: ['git.local/web'] });
});

test('an address of a machine with a short name is asked there', () => {
  const wanted = named('work/team/new');
  const picked = pickRepo(repos, 'git@work:team/new.git', wanted);
  expect(picked).toEqual({ is: 'elsewhere', repo: wanted, near: [] });
});

test.each([
  ['notes', notes],
  ['code/notes/', notes],
  ['TEAM/web.git', web],
])('%s is enough if only one ends in it', (text, one) => {
  expect(pickRepo(repos, text)).toEqual({ is: 'here', one });
});

test('a part of a word is not enough, and two that end in it are both named', () => {
  expect(pickRepo(repos, 'otes')).toEqual({ is: 'none', near: ['/code/notes'] });
  const names = ['example.com/team/web', 'git.local/web'];
  expect(pickRepo(repos, 'web')).toEqual({ is: 'many', names });
});
