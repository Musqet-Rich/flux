import { expect, test } from 'vitest';

import { homePath } from './home-path.ts';

test('folds the home directory to ~ and leaves other paths whole', () => {
  expect(homePath('/Users/user/code/flux', '/Users/user')).toBe('~/code/flux');
  expect(homePath('/Users/user', '/Users/user')).toBe('~');
  expect(homePath('/Users/user/code/flux', '/Users/user/')).toBe('~/code/flux');
  expect(homePath('/Users/username/code', '/Users/user')).toBe('/Users/username/code');
  expect(homePath('/srv/repos/app', '/home/flux')).toBe('/srv/repos/app');
  expect(homePath('/home/flux/repos/app', null)).toBe('/home/flux/repos/app');
  expect(homePath('/home/flux/repos/app', '/')).toBe('/home/flux/repos/app');
});
