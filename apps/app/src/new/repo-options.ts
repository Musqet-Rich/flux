import type { BoxRepo, Repo } from '@flux/protocol';

import type { RepoChoice } from './repo-choice.ts';
import { repoChoice } from './repo-choice.ts';

// One line of the list to choose a repo from.
export interface RepoOption {
  value: string;
  name: string;
  choice: RepoChoice;
}

const none: RepoOption = { value: '', name: 'No repo', choice: repoChoice.none };
const byAddress: RepoOption = {
  value: 'address',
  name: 'Another one, by its address',
  choice: { is: 'address', text: '' },
};

const optionOf = (repo: Repo, name: string): RepoOption => ({
  value: `repo ${repoChoice.fullName(repo)}`,
  name,
  choice: { is: 'listed', repo },
});

const listed = (all: readonly BoxRepo[]): RepoOption[] =>
  all
    .map(({ repo }) => optionOf(repo, repoChoice.nameAmong(repo, all)))
    .toSorted((one, other) => one.name.localeCompare(other.name));

const absent = (one: RepoOption): RepoOption => ({ ...one, name: `${one.name} (not there)` });

// On a box that cannot start in a repo: only what was chosen before, to let go of it.
const toLetGo = (choice: RepoChoice): { options: readonly RepoOption[]; chosen: RepoOption } => {
  if (choice.is === 'none') return { options: [none], chosen: none };
  const own =
    choice.is === 'address'
      ? { ...byAddress, choice }
      : optionOf(choice.repo, repoChoice.nameAmong(choice.repo, []));
  const chosen = absent(own);
  return { options: [none, chosen], chosen };
};

// What can be chosen on a box, and which of it is. The one that was chosen is always there to see,
// also if this box does not have it.
const onBox = (
  all: readonly BoxRepo[],
  choice: RepoChoice,
  box: string | undefined,
): { options: readonly RepoOption[]; chosen: RepoOption } => {
  const options = [none, ...listed(all), byAddress];
  if (choice.is === 'none') return { options, chosen: none };
  // With what is written in its field.
  if (choice.is === 'address') return { options, chosen: { ...byAddress, choice } };
  const { repo } = choice;
  const known = all.find((one) => repoChoice.isSame(one.repo, repo));
  const found =
    known && options.find(({ choice: one }) => one.is === 'listed' && one.repo === known.repo);
  if (found) return { options, chosen: found };
  const isHere = repoChoice.meant(choice, box) !== undefined;
  const named = optionOf(repo, repoChoice.nameAmong(repo, all));
  const own = isHere ? named : absent(named);
  return { options: [none, own, ...options.slice(1)], chosen: own };
};

export const repoOptions = { onBox, toLetGo };
