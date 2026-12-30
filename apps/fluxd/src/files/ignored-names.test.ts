import { expect, test } from 'vitest';

import type { Git } from '../repos/open-git.ts';
import type { Ran } from '../repos/run-program.ts';
import { ignoredNames } from './ignored-names.ts';

const good: Ran = { how: 'done', code: 0, output: '', said: '' };

// Stands in for git where the disk of this computer cannot have such names, and for what goes wrong.
const gitThat = (answers: Partial<Ran>): { git: Git; asked: unknown[] } => {
  const asked: unknown[] = [];
  const run: Git['run'] = (folder, args, how) => {
    asked.push([folder, how?.input]);
    return Promise.resolve({ ...good, ...answers });
  };
  return { git: { run, hostOf: (alias) => Promise.resolve(alias), close: () => {} }, asked };
};

const inside = { folder: '/own', parts: ['a', '\u00E9', 'b'], names: ['c\u00E9', 'd'] };

test('in a folder whose name is not UTF-8 git is asked from the one above it', async () => {
  const { git, asked } = gitThat({ output: './\u00E9/b/c\u00E9\0' });
  expect(await ignoredNames(git, inside, Infinity)).toEqual(new Set(['c\u00E9']));
  expect(asked[0]).toEqual(['/own/a', './\u00E9/b/c\u00E9\0./\u00E9/b/d\0']);
});

test.each([
  ['it ignores none', { how: 'failed', code: 1 }],
  ['there is no repo', { how: 'failed', code: 128, said: 'fatal: not a git repository (or any' }],
  [
    'the repo above is gone, in the words of a newer git',
    {
      how: 'failed',
      code: 128,
      said: 'fatal: gitfile does not point to a valid repository: /.git',
    },
  ],
  [
    'the repo has its files elsewhere',
    { how: 'failed', code: 128, said: 'must be run in a work tree' },
  ],
  ['there is no git', { how: 'missing', code: null }],
] as const)('nothing is ignored if %s', async (_, ran) => {
  expect(await ignoredNames(gitThat(ran).git, inside, Infinity)).toEqual(new Set());
});

test.each([
  ['too_slow', { how: 'late', code: null }],
  ['failed', { how: 'failed', code: 128, said: 'fatal: detected dubious ownership at hunter2' }],
] as const)('if git cannot say what it ignores the code is %s', async (code, ran) => {
  const asked = ignoredNames(gitThat(ran).git, inside, Infinity);
  await expect(asked).rejects.toMatchObject({
    code,
    message: expect.not.stringContaining('hunter2'),
  });
});
