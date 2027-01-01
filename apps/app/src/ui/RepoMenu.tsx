import type { ReactElement } from 'react';

import type { NewRepo } from '../hooks/useNewRepo.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { NewSession } from '../new/new-session.ts';
import { repoChoice } from '../new/repo-choice.ts';
import { rowText } from '../new/row-text.ts';
import { ChoiceList } from './ChoiceList.tsx';
import type { Frame } from './NewMenu.tsx';
import { NewMenu } from './NewMenu.tsx';
import { RepoFields } from './RepoFields.tsx';

interface Props {
  fresh: Pick<NewSession, 'folder' | 'isInFolder' | 'repo' | 'branch' | 'kept'>;
  folder: string;
  repo: NewRepo;
  // What is wrong with the folder or the repo.
  wrong: string | undefined;
  frame: Frame;
}

// No repo has an empty one, and each other value has a word in front.
const ownFolder = 'folder';

// Where a new session works: in no repo, in one of its box or by its address, or in another folder. All
// that there is to say of it stands in here, and what cannot wait on the screen too.
export const RepoMenu = (props: Props): ReactElement => {
  const { fresh, folder, repo, wrong, frame } = props;
  const { options, chosen, notes } = repo;
  const { isStill } = frame;
  const { choice } = chosen;
  const isFolderChosen = useWatched(fresh.isInFolder) || folder.trim() !== '';
  const isInFolder = isFolderChosen && choice.is === 'none';
  const pick = (value: string): void => {
    const found = options.find((one) => one.value === value)?.choice ?? repoChoice.none;
    fresh.kept.toPlace(value === ownFolder ? { is: 'folder' } : found);
  };
  return (
    <NewMenu
      title="Repo"
      {...rowText.place(repo, folder)}
      mark={wrong ?? notes.find(({ mark }) => mark !== undefined)?.mark}
      frame={frame}
    >
      {(done) => (
        <>
          <ChoiceList
            label="Repo"
            value={isInFolder ? ownFolder : chosen.value}
            options={[
              ...options.map(({ value, name, choice: { is } }) => ({
                value,
                name,
                hasMore: is === 'address',
              })),
              { value: ownFolder, name: 'Another folder…', hasMore: true },
            ]}
            {...{ isStill, pick, done }}
          />
          <RepoFields
            {...{ fresh, folder, repo, wrong, isInFolder, isStill }}
            isPhone={frame.isPhone}
          />
        </>
      )}
    </NewMenu>
  );
};
