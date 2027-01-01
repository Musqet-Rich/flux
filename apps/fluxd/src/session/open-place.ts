import type { CommandArgs, Repo } from '@flux/protocol';
import { branchName } from '@flux/protocol';

import { NoBranchError } from '../repos/no-branch-error.ts';
import { type Picked, pickRepo } from '../repos/pick-repo.ts';
import { whyNoWorktree } from '../repos/why-no-worktree.ts';
import type { ToolPlace } from './flux-tool.ts';
import { leftovers } from './leftovers.ts';
import { quotedName } from './quoted-name.ts';
import { repoGiven } from './repo-given.ts';

type Input = Readonly<Record<string, unknown>>;

// Where a new session is to work.
export interface OpenPlace {
  readonly args: Pick<CommandArgs['session.open'], 'repo' | 'branch' | 'worktree'>;
  readonly needs?: readonly string[];
  // For the agent that asked.
  readonly text: string;
}

type Where = OpenPlace | { readonly refused: string };

const noText =
  'The repo could not be read. Give its name or address, or its full folder on this box.';
const noBranch =
  'The branch could not be read. Give its name alone, or leave it out for a new one from the default branch.';
const noSwitch =
  'Whether it gets a worktree could not be read. Give true or false, or leave it out.';
const needsRepo = 'A worktree and a branch are of a repo. Name the repo as well.';
const isOthers =
  'Without a worktree it works in the folder as it is, where others may work too, so it cannot be given another branch. Leave out the branch or "worktree".';

const listOf = (names: readonly string[]): string => names.map((one) => quotedName(one)).join(', ');

const orNear = (near: readonly string[]): string =>
  near.length === 0 ? '' : ` Names like it: ${listOf(near)}.`;

const notAll =
  'Flux did not get through all folders where it looks for repos, so it may be there all the same.';
const mayHang = 'If a folder gives no answer, it waits for that.';

// Why no repo of this box can be said to be the one that is meant.
const whyNone = (picked: Extract<Picked, { is: 'many' | 'none' }>, isCut: boolean): string =>
  picked.is === 'many'
    ? `More than one repo ends in that name: ${listOf(picked.names.slice(0, 5))}. Give the whole name.`
    : `${isCut ? `No repo of that name was found. ${notAll}` : 'This box knows no repo of that name.'}${orNear(picked.near)} Give one of its own names, ${isCut ? 'its full folder, ' : ''}or the address of the remote to have it cloned.`;

// In the folder itself.
const asItIs = (
  box: string,
  picked: Extract<Picked, { is: 'here' | 'elsewhere' }>,
  isCut: boolean,
): Where => {
  const folder = picked.is === 'here' ? picked.one.folder : picked.repo.folder;
  if (typeof folder !== 'string') {
    const near = orNear(picked.is === 'here' ? [] : picked.near);
    return {
      refused: isCut
        ? `That repo was not found. ${notAll}${near} Give its full folder. Or leave out "worktree": then Flux looks for it to the end, and clones it if it is not there. ${mayHang}`
        : `This box does not have that repo yet.${near} Leave out "worktree", and it is cloned for the session.`,
    };
  }
  return {
    args: { repo: { box, folder, remote: null } },
    text: `It works in the folder ${quotedName(folder)} itself, where others may work too.`,
  };
};

const nameOf = (repo: Repo): string => quotedName(repo.remote ?? repo.folder ?? '');

// Asked before anything is opened: a session whose worktree cannot be made stands still.
const inWorktree = async (
  { check, log }: ToolPlace,
  picked: Extract<Picked, { is: 'here' | 'elsewhere' }>,
  branch: string | undefined,
  isCut: boolean,
): Promise<Where> => {
  const repo = picked.is === 'here' ? picked.one.repo : picked.repo;
  try {
    await check({ repo, branch, mark: leftovers.environment(log.session) });
  } catch (error) {
    const near = picked.is === 'here' ? '' : orNear(picked.near);
    const next =
      error instanceof NoBranchError
        ? 'Name a branch that is there, or leave it out for a new one from the default branch.'
        : `Check the repo that you named.${near}`;
    return { refused: `${whyNoWorktree(error)} ${next}` };
  }
  const clone =
    picked.is === 'elsewhere' && typeof repo.remote === 'string'
      ? isCut
        ? ` The repo was not found. ${notAll} It is looked for to the end, and cloned if it is not there, which can take a while. ${mayHang}`
        : ' This box does not have the repo yet, so it is cloned first, which can take a while.'
      : '';
  const from = branch === undefined ? 'the default branch' : `the branch ${quotedName(branch)}`;
  return {
    args: {
      repo,
      ...(typeof repo.remote !== 'string' && { worktree: true }),
      ...(branch !== undefined && { branch }),
    },
    // A box without it would start in the folder itself.
    needs: ['worktree'],
    text: `It gets a worktree of ${nameOf(repo)} from ${from}, and begins once that is made.${clone} If it cannot be made, the session waits and says why.`,
  };
};

// Where a session is to work that a manager opens. What is left out is as in the operator's own form for a
// new one: a repo means a worktree of it, and no repo the folder that holds them all.
export const openPlace = async (
  place: ToolPlace,
  { repo: given, branch: from, worktree: wants }: Input,
): Promise<Where> => {
  const [repo, branch, worktree] = [given ?? undefined, from ?? undefined, wants ?? undefined];
  if (worktree !== undefined && typeof worktree !== 'boolean') return { refused: noSwitch };
  if (branch !== undefined && !branchName.isName(branch)) return { refused: noBranch };
  if (repo === undefined) {
    if (branch !== undefined || worktree === true) return { refused: needsRepo };
    return { args: {}, text: 'It works in the folder that holds all repos of this box.' };
  }
  if (typeof repo !== 'string' || repo.trim() === '') return { refused: noText };
  if (worktree === false && branch !== undefined) return { refused: isOthers };
  const { repos, cut: isCut = false } = await place.repos();
  const picked = pickRepo(repos, repo, repoGiven(place.box, repo));
  if (picked.is === 'many' || picked.is === 'none') return { refused: whyNone(picked, isCut) };
  return worktree === false
    ? asItIs(place.box, picked, isCut)
    : inWorktree(place, picked, branch, isCut);
};
