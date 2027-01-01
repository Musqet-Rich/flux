import type { BoxRepo, Repo } from '@flux/protocol';
import { branchName } from '@flux/protocol';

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
  // Whether this box can start in a repo at all.
  isOffered: boolean;
}

// What is said about the repos without holding Start.
export interface RepoNote {
  text: string;
  // `screen`: it has to be seen without opening anything.
  at: 'menu' | 'screen';
  // What to say in its place where it stands right after "… is away".
  afterAway?: string;
  // What the mark at the choice says, if it gets one. A box that is away or too old has none, and that is
  // meant so: its note is on the screen, and what is wrong is the box and not the choice.
  mark?: string;
}

const inMenu = (text: string): RepoNote => ({ text, at: 'menu' });
const onScreen = (text: string): RepoNote => ({ text, at: 'screen' });

// Empty is the usual one.
const isOddBranch = (branch: string): boolean =>
  branch.trim() !== '' && !branchName.isName(branch.trim());

// Why a session cannot start in what was chosen.
const wrong = ({ choice, repo, branch, isOffered }: Chosen, box: string): string | undefined => {
  if (choice.is === 'none') return undefined;
  if (!isOffered) {
    const name = choice.is === 'listed' ? repoChoice.nameAmong(choice.repo, []) : 'that repo';
    return repoText.notOffered(name, box);
  }
  if (repo !== undefined) return isOddBranch(branch) ? repoText.noBranch : undefined;
  if (choice.is === 'listed') return repoText.notHere(repoChoice.nameAmong(choice.repo, []), box);
  return choice.text.trim() === '' ? repoText.wantsAddress : repoText.noAddress;
};

const ofStart = (
  { choice, repo, branch, isOffered }: Chosen,
  all: readonly BoxRepo[],
): RepoNote[] => {
  if (repo === undefined || !isOffered) return [];
  const known = all.find((one) => repoChoice.isSame(one.repo, repo));
  const start = {
    name: repoChoice.nameAmong(repo, all),
    branch: branch.trim(),
    usual: known?.branch ?? undefined,
    hasRemote: typeof repo.remote === 'string',
  };
  return [
    ...(choice.is === 'address' ? [repoText.understood(repoChoice.fullName(repo))] : []),
    ...(isOddBranch(branch) ? [] : [repoText.place(start)]),
    repoText.leftBehind,
  ].map((text) => inMenu(text));
};

const ofList = (repos: BoxRepos, { name, isAwake }: BoxChoice): RepoNote[] => {
  if (!isAwake) return [{ ...onScreen(repoText.isAway(name)), afterAway: repoText.untilThen }];
  if (repos.is === 'asking') return [inMenu(repoText.looking(name))];
  if (repos.is === 'failed') {
    return [{ ...onScreen(repoText.failed(name, repos.code)), mark: repoText.noList }];
  }
  if (repos.isCut) return [{ ...inMenu(repoText.mayLack), mark: repoText.maybeMore }];
  return repos.repos.length === 0 ? [inMenu(repoText.empty(name))] : [];
};

// Of a box that says what it can do, and cannot do this.
const ofOld = (box: string): RepoNote[] => [onScreen(repoText.tooOld(box))];

export const repoNotes = { isOddBranch, wrong, ofStart, ofList, ofOld };
