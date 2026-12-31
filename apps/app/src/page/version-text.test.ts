import { expect, test } from 'vitest';

import { versionText } from './version-text.ts';

test('a release names its commit, and a development build says that it is one', () => {
  expect(versionText({ version: '3.0.0-rc.1', commit: 'abcdef0'.padEnd(40, '1') })).toBe(
    'This app is Flux 3.0.0-rc.1, made from commit abcdef0.',
  );
  expect(versionText({ version: '3.0.0-dev', commit: null })).toBe(
    'This app is Flux 3.0.0-dev, a development build.',
  );
});
