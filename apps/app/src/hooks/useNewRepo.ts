import type { Repo } from '@flux/protocol';

import type { Value } from '../connection/value-list.ts';
import type { BoxChoice } from '../new/box-choices.ts';
import { repoChoice } from '../new/repo-choice.ts';
import { repoNotes } from '../new/repo-notes.ts';
import type { RepoOption } from '../new/repo-options.ts';
import { repoOptions } from '../new/repo-options.ts';
import { repoText } from '../new/repo-text.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useBoxRepos } from './useBoxRepos.ts';
import { useWatched } from './useWatched.ts';

export interface NewRepo {
  // Whether its box can start in one. If not, `options` holds only what was chosen before.
  isOffered: boolean;
  options: readonly RepoOption[];
  chosen: RepoOption;
  branch: string;
  isBranchWrong: boolean;
  // What the choice comes to on this box.
  repo: Repo | undefined;
  // Why it cannot start like this.
  wrong: string | undefined;
  notes: readonly string[];
  // Asks for the list once more, if it did not come.
  again: (() => void) | undefined;
}

// What a box can do beyond 3.0. Nothing if it has not said it.
const featuresOf = (values: readonly Value[], box: string): readonly string[] | undefined =>
  values.flatMap((one) =>
    one.kind === 'box.info' && one.box === box ? [one.body.features ?? []] : [],
  )[0];

// The repo for a session that is not there yet, on the box that is meant.
export const useNewRepo = (
  { connection, fresh }: Pick<AppParts, 'connection' | 'fresh'>,
  box: BoxChoice | undefined,
): NewRepo => {
  const { values } = useWatched(connection.values);
  // It stays what it is on every box. Without a word, a session would start in no repo.
  const choice = useWatched(fresh.repo);
  const branch = useWatched(fresh.branch);
  const features = box && featuresOf(values, box.box);
  const isOffered = features?.includes('worktree') === true;
  const asks = isOffered && box?.isAwake === true ? box.box : undefined;
  const { repos, again } = useBoxRepos({ connection }, asks);
  const all = repos.is === 'there' ? repos.repos : [];
  const chosen = { choice, repo: repoChoice.meant(choice, box?.box), branch, isOffered };
  const lacks = box && features && !isOffered ? [repoText.tooOld(box.name)] : [];
  // An address needs no list.
  const ofList = box && isOffered && choice.is !== 'address' ? repoNotes.ofList(repos, box) : [];
  return {
    isOffered,
    ...(isOffered ? repoOptions.onBox(all, choice, box?.box) : repoOptions.toLetGo(choice)),
    branch,
    isBranchWrong: repoNotes.isOddBranch(branch),
    repo: chosen.repo,
    wrong: box && repoNotes.wrong(chosen, box.name),
    notes: [...repoNotes.ofStart(chosen, all), ...ofList, ...lacks],
    again: asks !== undefined && repos.is === 'failed' ? again : undefined,
  };
};
