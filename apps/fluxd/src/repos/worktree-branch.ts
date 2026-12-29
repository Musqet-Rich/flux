import type { Git } from './open-git.ts';
import { RepoError } from './repo-error.ts';

export interface BranchAsk {
  // The main checkout.
  readonly folder: string;
  // The commit to start from.
  readonly commit: string;
  // The branch that was asked for, if any was.
  readonly wanted: string | undefined;
  // Says which session it is, in a few letters.
  readonly tag: string;
}

const isUsed = async (git: Git, folder: string, ref: string): Promise<boolean> => {
  const { output } = await git.run(folder, ['worktree', 'list', '--porcelain']);
  return output.split('\n').includes(`branch ${ref}`);
};

// Whether the branch can be put on this commit and nothing is lost by it, nor moved under anybody.
const isFree = async (git: Git, { folder, commit }: BranchAsk, name: string): Promise<boolean> => {
  const ref = `refs/heads/${name}`;
  const { how, code } = await git.run(folder, ['show-ref', '--verify', '--quiet', ref]);
  if (how === 'failed' && code === 1) return true;
  if (how !== 'done' || (await isUsed(git, folder, ref))) return false;
  const { how: is } = await git.run(folder, ['merge-base', '--is-ancestor', ref, commit]);
  return is === 'done';
};

// One after the other: nearly always the first is free, and each look starts git.
const firstFree = async (
  git: Git,
  ask: BranchAsk,
  [name, ...others]: readonly string[],
): Promise<string> => {
  if (name === undefined) throw new RepoError('There is no free name for its branch.');
  return (await isFree(git, ask, name)) ? name : firstFree(git, ask, others);
};

// The local branch for a worktree: the one that was asked for, or a new one. One that is checked out
// somewhere, or has commits that would be lost, is left as it is and another name taken.
export const worktreeBranch = async (git: Git, ask: BranchAsk): Promise<string> => {
  const { wanted, tag } = ask;
  const base = wanted === undefined ? `flux-${tag}` : `${wanted}-${tag}`;
  const names = [
    ...(wanted === undefined ? [] : [wanted]),
    base,
    ...[2, 3, 4, 5].map((at) => `${base}-${String(at)}`),
  ];
  return firstFree(git, ask, names);
};
