import { expect, test } from 'vitest';

import { saysNoRepo } from './says-no-repo.ts';

test.each([
  ['fatal: not a git repository (or any of the parent directories): .git', true],
  ['fatal: not a git repository: /gone', true],
  ['fatal: gitfile does not point to a valid repository: /own/.git', true],
  ["fatal: detected dubious ownership in repository at '/own'", false],
  ['fatal: invalid gitfile format: /own/.git', false],
  ['', false],
])('"%s" says that there is no repo: %s', (said, isNone) => {
  expect(saysNoRepo(said)).toBe(isNone);
});
