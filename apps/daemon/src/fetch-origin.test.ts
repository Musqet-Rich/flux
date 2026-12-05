import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';

import { gitIn } from '../test/git-in.ts';
import { tempRepo } from '../test/temp-repo.ts';
import { createGitService } from './create-git-service.ts';
import { fetchOrigin } from './fetch-origin.ts';

// A manager's new session starts from origin, fetched first (friction F13): against a real clone
// whose origin moved on, a repository with no origin at all, a branch only origin has, one origin
// has since deleted or merged, a mirror, an offline fetch, and a clone with no `origin/HEAD`.

afterEach(() => {
  vi.restoreAllMocks();
});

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
  expect(await git.fetchOrigin(clone, 'feat')).toBe('origin/main');
  expect(await git.revParse(clone, 'origin/main')).toBe(await git.revParse(origin, 'main'));
});

test('with no origin it answers null and logs the failed fetch', async () => {
  const { repo } = await tempRepo();
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(await createGitService().fetchOrigin(repo, 'feat')).toBeNull();
  expect(logged).toHaveBeenCalledWith(expect.stringMatching(/fetching origin in .* failed/u));
});

// Friction S2: a branch only on origin (an open PR's) would lose its commits if begun afresh.
test('a branch origin already has starts from it, at its newest commit', async () => {
  const { root, repo: origin } = await tempRepo();
  const clone = join(root, 'clone');
  gitIn(root, ['clone', '-q', origin, clone]);
  gitIn(origin, ['switch', '-q', '-c', 'pr']);
  commit(origin, 'pr work');
  const git = createGitService();
  expect(await git.fetchOrigin(clone, 'pr')).toBe('origin/pr');
  expect(await git.revParse(clone, 'origin/pr')).toBe(await git.revParse(origin, 'pr'));
});

test('a branch origin has since deleted is pruned, so it starts from the default branch', async () => {
  const { root, repo: origin } = await tempRepo();
  const clone = join(root, 'clone');
  gitIn(origin, ['branch', 'pr']);
  gitIn(root, ['clone', '-q', origin, clone]);
  gitIn(origin, ['branch', '-D', 'pr']);
  expect(await createGitService().fetchOrigin(clone, 'pr')).toBe('origin/main');
});

// A mirror is not fetched: its branches are its own, and remote-tracking refs written into it would
// be copied to origin by a `push --mirror`.
test('a mirror clone is not fetched: its own branches stay and it gains no origin/* refs', async () => {
  const { root, repo: origin } = await tempRepo();
  const mirror = join(root, 'mirror.git');
  gitIn(root, ['clone', '-q', '--mirror', origin, mirror]);
  gitIn(mirror, ['branch', 'work', 'main']);
  gitIn(origin, ['branch', 'pr']);
  expect(await createGitService().fetchOrigin(mirror, 'work')).toBeNull();
  expect(gitIn(mirror, ['branch', '--list', 'work']).trim()).toBe('work');
  expect(gitIn(mirror, ['for-each-ref', 'refs/remotes']).trim()).toBe('');
  expect(gitIn(mirror, ['branch', '--list', 'pr']).trim()).toBe('');
});

// A remote added with `--mirror=fetch` is fetched (it has no `remote.origin.mirror`), and its
// configured refspec (`+refs/*:refs/*`) would force its `main` back to origin's.
test("a fetch-mirror's unpushed commit on a branch origin also has is kept", async () => {
  const { root, repo: origin } = await tempRepo();
  const mirror = join(root, 'mirror.git');
  gitIn(root, ['init', '-q', '--bare', mirror]);
  gitIn(mirror, ['remote', 'add', '--mirror=fetch', 'origin', origin]);
  gitIn(mirror, ['fetch', '-q', 'origin']);
  const tree = gitIn(mirror, ['rev-parse', 'main^{tree}']).trim();
  const who = ['-c', 'user.email=t@x', '-c', 'user.name=t'];
  const ahead = gitIn(mirror, [...who, 'commit-tree', tree, '-p', 'main', '-m', 'unpushed']).trim();
  gitIn(mirror, ['update-ref', 'refs/heads/main', ahead]);
  await createGitService().fetchOrigin(mirror, 'main');
  expect(gitIn(mirror, ['rev-parse', 'refs/heads/main']).trim()).toBe(ahead);
});

// Friction #261 C: a merged PR branch origin never deleted holds nothing main lacks.
test('a branch origin has merged into its default branch starts from the default branch', async () => {
  const { root, repo: origin } = await tempRepo();
  const clone = join(root, 'clone');
  gitIn(origin, ['switch', '-q', '-c', 'old']);
  commit(origin, 'pr work');
  gitIn(origin, ['switch', '-q', 'main']);
  commit(origin, 'meanwhile');
  const who = ['-c', 'user.email=t@x', '-c', 'user.name=t'];
  gitIn(origin, [...who, 'merge', '-q', '--no-ff', '-m', 'merge old', 'old']);
  gitIn(root, ['clone', '-q', origin, clone]);
  expect(await createGitService().fetchOrigin(clone, 'old')).toBe('origin/main');
});

// One cut from an older commit and not yet worked on (a stacked PR's, a backport's) keeps its base.
test('a branch under the default branch that it never merged keeps its own base', async () => {
  const { root, repo: origin } = await tempRepo();
  const clone = join(root, 'clone');
  gitIn(origin, ['branch', 'backport']);
  commit(origin, 'later');
  gitIn(root, ['clone', '-q', origin, clone]);
  expect(await createGitService().fetchOrigin(clone, 'backport')).toBe('origin/backport');
});

// Friction #261 D: offline, the last fetched `origin/<branch>` still serves, its commits kept.
test('a failed fetch still starts a branch from the origin/<branch> fetched before', async () => {
  const { root, repo: origin } = await tempRepo();
  const clone = join(root, 'clone');
  gitIn(origin, ['switch', '-q', '-c', 'pr']);
  commit(origin, 'pr work');
  gitIn(origin, ['switch', '-q', 'main']);
  gitIn(root, ['clone', '-q', origin, clone]);
  const pr = gitIn(clone, ['rev-parse', 'origin/pr']).trim();
  gitIn(clone, ['remote', 'set-url', 'origin', join(root, 'gone')]);
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const git = createGitService();
  expect(await git.fetchOrigin(clone, 'pr')).toBe('origin/pr');
  expect(await git.revParse(clone, 'origin/pr')).toBe(pr);
  expect(logged).toHaveBeenCalledWith(expect.stringMatching(/fetching origin in .* failed/u));
});

test('a failed fetch asks origin nothing more', async () => {
  const calls: string[] = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
  // Offline: every git call fails, the mirror check, the fetch and the two lookups after it.
  const git = (_repo: string, args: string[]): Promise<string> => {
    calls.push(args.slice(0, 1).join(''));
    return Promise.reject(new Error('offline'));
  };
  expect(await fetchOrigin(git, '/r', 'feat')).toBeNull();
  expect(calls).toEqual(['config', 'fetch', 'rev-parse', 'rev-parse']);
});

// Friction S1: a repository given its origin by `remote add` has no `origin/HEAD` before git 2.48.
test('with no origin/HEAD it asks origin for its default branch', async () => {
  const { root, repo: origin } = await tempRepo();
  const repo = join(root, 'added');
  gitIn(root, ['init', '-q', repo]);
  gitIn(repo, ['remote', 'add', 'origin', origin]);
  // Git 2.48 on makes `origin/HEAD` at the fetch; this keeps the older behaviour.
  gitIn(repo, ['config', 'remote.origin.followRemoteHEAD', 'never']);
  expect(await createGitService().fetchOrigin(repo, 'feat')).toBe('origin/main');
});
