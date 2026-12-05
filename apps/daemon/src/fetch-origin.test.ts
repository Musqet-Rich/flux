import { join } from 'node:path';
import { expect, test, vi } from 'vitest';

import { gitIn } from '../test/git-in.ts';
import { tempRepo } from '../test/temp-repo.ts';
import { createGitService } from './create-git-service.ts';

// A manager's new session starts from the remote's default branch, fetched first (friction F13):
// against a real clone whose origin moved on, and a repository with no origin at all.

const commit = (repo: string, message: string): void => {
  gitIn(repo, [
    '-c',
    'user.email=t@x',
    '-c',
    'user.name=t',
    'commit',
    '-q',
    '--allow-empty',
    '-m',
    message,
  ]);
};

test("it fetches origin and names its default branch, at the origin's newest commit", async () => {
  const { root, repo: origin } = await tempRepo();
  const clone = join(root, 'clone');
  gitIn(root, ['clone', '-q', origin, clone]);
  commit(origin, 'later');
  const git = createGitService();
  expect(await git.fetchOrigin(clone)).toBe('origin/main');
  expect(await git.revParse(clone, 'origin/main')).toBe(await git.revParse(origin, 'main'));
});

test('with no origin it answers null and logs the failed fetch', async () => {
  const { repo } = await tempRepo();
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(await createGitService().fetchOrigin(repo)).toBeNull();
  expect(logged).toHaveBeenCalledWith(expect.stringMatching(/fetching origin in .* failed/u));
  logged.mockRestore();
});
