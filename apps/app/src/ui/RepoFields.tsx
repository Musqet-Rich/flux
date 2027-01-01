import type { ReactElement } from 'react';
import { useId } from 'react';

import type { NewRepo } from '../hooks/useNewRepo.ts';
import type { NewSession } from '../new/new-session.ts';
import { Notes } from './Notes.tsx';
import { PathField } from './PathField.tsx';

interface Props {
  fresh: Pick<NewSession, 'folder' | 'repo' | 'branch'>;
  folder: string;
  repo: NewRepo;
  wrong: string | undefined;
  // Another folder is what was chosen.
  isInFolder: boolean;
  isStill: boolean;
  isPhone: boolean;
}

const folderNote = (folder: string): string =>
  folder.trim() === '' ? 'Starts in the folder above your repos.' : 'Starts in that folder.';

interface NoteProps {
  about: string;
  wrong: string | undefined;
  isPhone: boolean;
  // What is said if nothing is wrong.
  children: string | undefined;
}

// It is said aloud from here only on a phone: the sheet makes the one on the screen silent.
const PlaceNote = ({ about, wrong, isPhone, children }: NoteProps): ReactElement => {
  const Note = isPhone ? 'output' : 'div';
  return (
    <Note id={about} className={`note${wrong === undefined ? '' : ' bad'}`}>
      <Notes of={[wrong ?? children]} />
    </Note>
  );
};

// What there is to fill in for the place that was chosen, and all that there is to say of it.
export const RepoFields = (props: Props): ReactElement => {
  const { fresh, folder, repo, wrong, isInFolder, isStill, isPhone } = props;
  const about = useId();
  const { isOffered, branch, isBranchWrong, notes, chosen } = repo;
  const { choice } = chosen;
  return (
    <>
      <div className="opts">
        {isInFolder ? (
          <PathField
            {...{ isStill, about }}
            label="Folder"
            hint="/home/you/project"
            text={folder}
            isWrong={wrong !== undefined}
            change={fresh.folder.set}
          />
        ) : null}
        {isOffered && choice.is === 'address' ? (
          <PathField
            {...{ isStill, about }}
            label="Address of the repo"
            hint="https://example.com/team/web"
            text={choice.text}
            isWrong={repo.repo === undefined && choice.text.trim() !== ''}
            change={(text) => {
              fresh.repo.set({ is: 'address', text });
            }}
          />
        ) : null}
        {isOffered && choice.is !== 'none' ? (
          <PathField
            {...{ isStill, about }}
            label="Branch, if it matters"
            hint="The usual one"
            text={branch}
            isWrong={isBranchWrong}
            change={fresh.branch.set}
          />
        ) : null}
      </div>
      <PlaceNote {...{ about, wrong, isPhone }}>
        {choice.is === 'none' ? folderNote(folder) : undefined}
      </PlaceNote>
      <div className="note">
        <Notes of={notes.map(({ text }) => text)} />
      </div>
    </>
  );
};
