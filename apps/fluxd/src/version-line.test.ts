import { expect, test } from 'vitest';

import { versionLine } from './version-line.ts';

test('a release names its commit, and a development build says that it is one', () => {
  const commit = 'a'.repeat(40);
  expect(versionLine({ version: '3.0.0-rc.1', commit })).toBe(`fluxd 3.0.0-rc.1, commit ${commit}`);
  expect(versionLine({ version: '3.0.0-dev', commit: null })).toBe(
    'fluxd 3.0.0-dev, a development build',
  );
});
