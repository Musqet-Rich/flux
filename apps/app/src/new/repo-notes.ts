import type { BoxRepo, Repo } from '@flux/protocol';

import type { BoxRepos } from '../hooks/useBoxRepos.ts';
import type { BoxChoice } from './box-choices.ts';
import type { RepoChoice } from './repo-choice.ts';
import { repoChoice } from './repo-choice.ts';
import { repoText } from './repo-text.ts';

interface Chosen {
  choice: RepoChoice;
  // What the choice comes to on this box, if it is any good there.
  repo: Repo | undefined;
  branch: string;
}

// Why a session cannot start in what was chosen.
const wrong = ({ choice, repo }: Chosen, box: string): string | undefined => {
  if (repo !== undefined || choice.is === 'none') return undefined;
  if (choice.is === 'listed') return repoText.notHere(repoChoice.nameAmong(choice.repo, []), box);
  return choice.text.trim() === '' ? repoText.wantsAddress : repoText.noAddress;
};

const ofStart = ({ choice, repo, branch }: Chosen, all: readonly BoxRepo[]): string[] => {
  if (repo === undefined) return [];
  const known = all.find((one) => repoChoice.isSame(one.repo, repo));
  const start = {
    name: repoChoice.nameAmong(repo, all),
    branch: branch.trim(),
    usual: known?.branch ?? undefined,
    hasRemote: typeof repo.remote === 'string',
  };
  return [
    ...(choice.is === 'address' ? [repoText.understood(repoChoice.fullName(repo))] : []),
    repoText.place(start),
    repoText.leftBehind,
  ];
};

const ofList = (repos: BoxRepos, { name, isAwake }: BoxChoice): string[] => {
  if (!isAwake) return [repoText.isAway(name)];
  if (repos.is === 'asking') return [repoText.looking(name)];
  if (repos.is === 'failed') return [repoText.failed(name, repos.code)];
  if (repos.isCut) return [repoText.mayLack];
  return repos.repos.length === 0 ? [repoText.empty(name)] : [];
};

export const repoNotes = { wrong, ofStart, ofList };
