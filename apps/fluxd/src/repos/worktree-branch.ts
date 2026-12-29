import type { Git } from './open-git.ts';
import { RepoError } from './repo-error.ts';
import { whyGitFailed } from './why-git-failed.ts';

const tooLong = 'git took too long to list the branches.';

export interface BranchAsk {
  // The main checkout.
  readonly folder: string;
  // The commit to start from.
  readonly commit: string;
  // The branch that was asked for, if any was.
  readonly wanted: string | undefined;
  // What the repo calls its remote, if it has one.
  readonly remote: string | undefined;
  // Says which session it is, in a few letters.
  readonly tag: string;
}

const heads = 'refs/heads/';

interface Branches {
  // Each local one, with what it follows. Empty if nothing.
  readonly all: ReadonlyMap<string, string>;
  // Checked out in some worktree, also one that has no commit yet.
  readonly used: readonly string[];
}

const branchesOf = async (git: Git, folder: string): Promise<Branches> => {
  const [listed, trees] = await Promise.all([
    git.run(folder, ['for-each-ref', '--format=%(refname)%09%(upstream)', heads]),
    git.run(folder, ['worktree', 'list', '--porcelain']),
  ]);
  if (listed.how !== 'done') throw whyGitFailed(listed, tooLong);
  if (trees.how !== 'done') throw whyGitFailed(trees, tooLong);
  const lines = listed.output.split('\n').filter((line) => line !== '');
  return {
    all: new Map(lines.map((line) => [line.split('\t')[0] ?? '', line.split('\t')[1] ?? ''])),
    used: trees.output
      .split('\n')
      .filter((line) => line.startsWith('branch '))
      .map((line) => line.slice('branch '.length)),
  };
};

// Whether one of them takes the place of the other: many disks take two names for one that differ in
// capitals only, and `a` and `a/b` cannot both be there.
const collide = (one: string, other: string): boolean => {
  const [a, b] = [`${one.toLowerCase()}/`, `${other.toLowerCase()}/`];
  return a.startsWith(b) || b.startsWith(a);
};

// Whether the branch can be put on this commit and nothing is lost by it, nor moved under anybody.
const isFree = async (
  git: Git,
  { folder, commit, remote }: BranchAsk,
  { all, used }: Branches,
  name: string,
): Promise<boolean> => {
  const ref = heads + name;
  const others = [...all.keys()].filter((one) => one !== ref);
  if ([...used, ...others].some((one) => collide(one, ref))) return false;
  const follows = all.get(ref);
  if (follows === undefined) return true;
  // What a person has it follow stays as it is.
  if (remote !== undefined && !['', `refs/remotes/${remote}/${name}`].includes(follows))
    return false;
  const { how } = await git.run(folder, ['merge-base', '--is-ancestor', ref, commit]);
  if (how !== 'done') return false;
  // Changes nothing, and git refuses it for one that is in the middle of a rebase somewhere.
  return (await git.run(folder, ['branch', '--no-track', '-f', '--', name, ref])).how === 'done';
};

// One after the other: nearly always the first is free, and each look starts git.
const firstFree = async (
  git: Git,
  ask: BranchAsk,
  branches: Branches,
  [name, ...others]: readonly string[],
): Promise<string> => {
  if (name === undefined) throw new RepoError('There is no free name for its branch.');
  return (await isFree(git, ask, branches, name)) ? name : firstFree(git, ask, branches, others);
};

// The local branch for a worktree: the one that was asked for, or a new one. One that is checked out
// somewhere, or has commits that would be lost, is left as it is and another name taken.
export const worktreeBranch = async (git: Git, ask: BranchAsk): Promise<string> => {
  const { wanted, tag } = ask;
  const own = `flux-${tag}`;
  const base = wanted === undefined ? own : `${wanted}-${tag}`;
  const names = [
    ...(wanted === undefined ? [] : [wanted]),
    base,
    ...[2, 3, 4, 5].map((at) => `${base}-${String(at)}`),
    // If there is an `a`, there can be nothing that begins with `a/`.
    ...(wanted === undefined ? [] : [own]),
  ];
  return firstFree(git, ask, await branchesOf(git, ask.folder), names);
};
