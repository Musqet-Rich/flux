import { expect, test } from 'vitest';

import { whyGitFailed } from './why-git-failed.ts';

const failed = { how: 'failed', code: 128, output: '' } as const;

test.each([
  ['Host key verification failed.', /^ssh does not know that server yet/u],
  ['git@example.invalid: Permission denied (publickey).', /^The server did not let this box in/u],
  [
    "fatal: could not read Username for 'https://x:hunter2@example.invalid': terminal prompts disabled",
    /^The server did not let this box in/u,
  ],
  [
    "fatal: could not create work tree dir '/x/hunter2': Permission denied",
    /^Flux may not write there on this box/u,
  ],
  [
    "error: cannot open '.git/FETCH_HEAD': Permission denied\nfatal: the end",
    /^Flux may not write there on this box/u,
  ],
  ['remote: Repository not found.', /^The server says that there is no such repo/u],
  ["fatal: unable to access 'https://hunter2@x/': Could not resolve host: x", /cannot be reached/u],
  ['fatal: detected dubious ownership in repository', /another user/u],
  ["fatal: Unable to create '/x/.git/index.lock': File exists.", /changing the repo/u],
  ['fatal: something with hunter2', /^git failed for a reason that Flux does not know \(128\)/u],
])('what git says about %j is told in words of its own', (said, words) => {
  const { message } = whyGitFailed({ ...failed, said }, 'late');
  expect(message).toMatch(words);
  expect(message).not.toContain('hunter2');
});

test('one that ended for another reason says that', () => {
  const said = 'Repository not found';
  expect(whyGitFailed({ ...failed, said, how: 'late' }, 'Too late.').message).toBe('Too late.');
  expect(whyGitFailed({ ...failed, said, how: 'missing' }, '').message).toContain('Install it');
  expect(whyGitFailed({ ...failed, said, how: 'ended' }, '').message).toContain('was ended');
});
