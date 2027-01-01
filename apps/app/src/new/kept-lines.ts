import type { ModelChoice } from '../model/offered-models.ts';
import type { NewFields } from './new-fields.ts';
import type { RepoChoice } from './repo-choice.ts';
import { repoChoice } from './repo-choice.ts';

type Fields = Pick<NewFields, 'folder' | 'isInFolder' | 'repo' | 'branch' | 'choice'>;

// Where a session can work: as `RepoChoice` has it, or in another folder.
export type Place = RepoChoice | { is: 'folder' };

// What was filled in at a line stays with that line while another one is chosen, as the arrow keys choose
// each that they come to. The fields hold only what belongs to the chosen line, so only that is sent.
// Nothing else reads the rest: an address can hold a password.
export interface KeptLines {
  toPlace: (to: Place) => void;
  // To another agent, as the models of one are none of the other's.
  toAgent: (from: string, to: string) => void;
  forget: () => void;
}

const keyOf = (choice: RepoChoice): string =>
  choice.is === 'listed'
    ? `repo ${choice.repo.box ?? ''} ${repoChoice.fullName(choice.repo)}`
    : choice.is;

const byDefault: ModelChoice = { model: null, effort: null };

export const keptLines = ({ folder, isInFolder, repo, branch, choice }: Fields): KeptLines => {
  const branches = new Map<string, string>();
  const models = new Map<string, ModelChoice>();
  let [path, address] = ['', ''];

  const leave = (): void => {
    const from = repo.now();
    branches.set(keyOf(from), branch.now());
    if (from.is === 'address') address = from.text;
    // Also one that came from the page before this one.
    if (isInFolder.now() || folder.now() !== '') path = folder.now();
  };
  return {
    toPlace: (to) => {
      leave();
      const chosen = to.is === 'folder' ? repoChoice.none : to;
      repo.set(chosen.is === 'address' ? { is: 'address', text: address } : chosen);
      branch.set(branches.get(keyOf(chosen)) ?? '');
      isInFolder.set(to.is === 'folder');
      folder.set(to.is === 'folder' ? path : '');
    },
    toAgent: (from, to) => {
      const { model, effort } = choice.now();
      models.set(from, { model, effort });
      choice.set({ ...(models.get(to) ?? byDefault), agent: to });
    },
    forget: () => {
      branches.clear();
      models.clear();
      [path, address] = ['', ''];
    },
  };
};
