import { lstat, readdir, realpath } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { inBatches } from './in-batches.ts';
import type { WorktreeToLeave } from './leave-worktree.ts';
import type { Git } from './open-git.ts';
import { RepoError } from './repo-error.ts';
import { reposInside } from './repos-inside.ts';
import { storesIn } from './stores-in.ts';

export interface WorktreeFacts extends Omit<WorktreeToLeave, 'session'> {
  // What git keeps for this worktree alone.
  readonly own: string;
}

const within = 60_000;
const unclear = 'git could not say what is in it, so it stays.';
const quiet = '--no-optional-locks';

// What git says in full. Everything else is no answer, and without one nothing is removed.
const say = async (git: Git, folder: string, args: readonly string[]): Promise<string> => {
  const { how, output, isCut } = await git.run(folder, args, { within });
  if (how !== 'done' || isCut === true) throw new RepoError(unclear);
  return output;
};

const parts = (output: string): string[] => output.split('\0').filter((one) => one !== '');

const ignored = '!! ';

// Whether there are changes without a commit, new files too, and what git ignores: a whole folder
// under one name if it can.
const filesIn = async (git: Git, folder: string): Promise<{ isClean: boolean; not: string[] }> => {
  const all = parts(
    await say(git, folder, [
      quiet,
      'status',
      '--porcelain',
      '-z',
      '--untracked-files=normal',
      '--ignored=matching',
      '--ignore-submodules=none',
    ]),
  );
  const not = all.filter((one) => one.startsWith(ignored));
  return { isClean: not.length === all.length, not: not.map((one) => one.slice(ignored.length)) };
};

const isThere = async (path: string): Promise<boolean> => {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
};

// Files that git was told not to look at (`git update-index`): it says nothing of changes in them.
// With a sparse checkout most of those are not there at all.
const hasOverlooked = async (git: Git, folder: string): Promise<boolean> => {
  const all = parts(await say(git, folder, ['ls-files', '-v', '-z']));
  const marked = all.filter((one) => /^[a-zS] /u.test(one)).map((one) => one.slice(2));
  const there = await Promise.all(marked.map((path) => isThere(join(folder, path))));
  return there.includes(true);
};

// A commit that none of these has, if there is one.
const beyond = (git: Git, folder: string, what: string[], known: string): Promise<string> =>
  say(git, folder, ['rev-list', '--max-count=1', ...what, '--not', known]);

// Its last commit is at a remote, as far as this box knows, or a merged pull request ends with it.
// Without a remote the branch that the repo itself is on has to have it.
const whyNotSafe = async (
  git: Git,
  { folder, merged, isMergedOnly = false }: WorktreeFacts,
): Promise<string | undefined> => {
  const last = (await say(git, folder, ['rev-parse', '--verify', 'HEAD^{commit}'])).trimEnd();
  if (merged.includes(last)) return undefined;
  if (isMergedOnly) return 'No merged pull request of the session ends with its last commit.';
  const hasRemote = (await say(git, folder, ['remote'])) !== '';
  const known = hasRemote ? '--remotes' : 'main-worktree/HEAD';
  if ((await beyond(git, folder, [last], known)) === '') return undefined;
  return hasRemote
    ? 'Its last commit is not pushed, and no merged pull request ends with it.'
    : 'Its last commit is not in the branch that the repo itself is on, and the repo has no remote.';
};

// Of a repo in the repo, such as a submodule, all has to be at its own remote, as nothing of it stays.
const hasOwnWork = async (git: Git, folder: string, isClean: boolean): Promise<boolean> => {
  if (!isClean) return true;
  const { how, code } = await git.run(folder, ['rev-parse', '--verify', '--quiet', 'refs/stash']);
  if (how !== 'failed' || code !== 1) return true;
  if (await hasOverlooked(git, folder)) return true;
  return (await beyond(git, folder, ['HEAD', '--branches'], '--remotes')) !== '';
};

// What git leaves there while it waits for somebody to go on, and what a person locks it with.
const signs: readonly (readonly [string, string])[] = [
  ...['rebase-merge', 'rebase-apply', 'MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD'].map(
    (name) => [name, 'git is in the middle of something there, such as a merge.'] as const,
  ),
  ['BISECT_LOG', 'git is in the middle of something there, such as a merge.'],
  ['locked', 'Somebody locked it with "git worktree lock".'],
];

type Found = { readonly why: string } | { readonly ignored: readonly string[] };

const inRepo = async (git: Git, folder: string, repo: string): Promise<Found> => {
  const name = relative(folder, repo);
  const files = await filesIn(git, repo);
  return (await hasOwnWork(git, repo, files.isClean))
    ? { why: `It holds another repo with work of its own: ${name}` }
    : { ignored: files.not.map((one) => join(name, one)) };
};

// Whether one of these holds the commits of none of the repos. That of a submodule is beside the
// worktree, also after its files were taken away.
const hasLoose = async (git: Git, stores: string[], repos: readonly string[]): Promise<boolean> => {
  if (stores.length === 0) return false;
  const used = await inBatches(repos, 1, async (repo) =>
    realpath((await say(git, repo, ['rev-parse', '--absolute-git-dir'])).trimEnd()),
  );
  const all = await Promise.all(stores.map((store) => realpath(store)));
  return all.some((store) => !used.includes(store));
};

const inside = async (git: Git, folder: string, own: string): Promise<Found> => {
  const { repos, hasBare } = await reposInside(folder, Date.now() + within);
  if (hasBare || (await hasLoose(git, await storesIn(join(own, 'modules')), repos))) {
    return { why: 'It holds the commits of another repo, without its files.' };
  }
  // Seldom more than a few, and each look starts git several times.
  const all = await inBatches(repos, 1, (repo) => inRepo(git, folder, repo));
  return (
    all.find((one) => 'why' in one) ?? {
      ignored: all.flatMap((one) => ('ignored' in one ? one.ignored : [])),
    }
  );
};

const changed = 'It has changes or new files without a commit.';

// Why a worktree has to stay, or what goes with it though git does not know it: the ignored files.
// Nothing is changed by it. Rejects with RepoError if that cannot be said.
export const whatWouldGo = async (git: Git, facts: WorktreeFacts): Promise<Found> => {
  const { folder, own } = facts;
  const inGit = new Set(await readdir(own));
  const sign = signs.find(([name]) => inGit.has(name));
  if (sign) return { why: sign[1] };
  const files = await filesIn(git, folder);
  if (!files.isClean) return { why: changed };
  if (await hasOverlooked(git, folder)) {
    return { why: 'git was told to overlook changes in some of its files.' };
  }
  const why = await whyNotSafe(git, facts);
  if (why !== undefined) return { why };
  const found = await inside(git, folder, own);
  if ('why' in found) return found;
  // That can take long, and somebody may have saved or committed something meanwhile.
  const now = await filesIn(git, folder);
  const whyNow = now.isClean ? await whyNotSafe(git, facts) : changed;
  return whyNow === undefined ? { ignored: [...now.not, ...found.ignored] } : { why: whyNow };
};
