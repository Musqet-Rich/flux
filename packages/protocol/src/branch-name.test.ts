import { expect, test } from 'vitest';

import { branchName } from './branch-name.ts';

test.each([
  'main',
  'mend/login-2',
  'flux/0123_4567',
  'v3.0',
  'a@b',
  '@/a',
  'größe',
  'a.locked/b',
  '$(touch${IFS}x);`y`&',
  'a'.repeat(300),
])('%s is the name of a branch', (name) => {
  expect(branchName.isName(name)).toBe(true);
});

test.each([
  null,
  7,
  '',
  '@',
  '-d',
  '--upload-pack=x',
  '/a',
  'a/',
  'a//b',
  '.a',
  'a/.b',
  'a.',
  'a..b',
  'a.lock',
  'a.lock/b',
  'a@{1}',
  'a b',
  'a\nb',
  'a\u007Fb',
  'a~1',
  'a^',
  'a:b',
  'a?',
  'a*',
  'a[b',
  'a\\b',
  'a'.repeat(301),
  'https://me:made-up-token@example.com/team/web', // secrets-allow: made up
  'ssh://git@example.com/team/web',
  'git@example.com:team/web.git',
])('%j is not', (name) => {
  expect(branchName.isName(name)).toBe(false);
});

test('a long run of the same letter takes no time', () => {
  for (const part of ['.', '/', '@', '.lock', 'a/']) {
    expect(branchName.isName(`${part.repeat(60)}:`)).toBe(false);
  }
});
