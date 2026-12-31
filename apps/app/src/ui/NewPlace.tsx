import type { ReactElement } from 'react';
import { useId } from 'react';

import type { NewRepo as RepoView } from '../hooks/useNewRepo.ts';
import type { BoxChoice } from '../new/box-choices.ts';
import type { NewSession } from '../new/new-session.ts';
import { NewRepo } from './NewRepo.tsx';
import { Notes } from './Notes.tsx';
import { PathField } from './PathField.tsx';

interface Props {
  all: readonly BoxChoice[];
  meant: BoxChoice | undefined;
  fresh: Pick<NewSession, 'box' | 'folder' | 'repo' | 'branch'>;
  folder: string;
  repo: RepoView;
  // What is wrong with the folder or the repo.
  wrong: string | undefined;
  isStill: boolean;
}

const folderNote = (folder: string): string =>
  folder.trim() === '' ? 'Starts in the folder above your repos.' : 'Starts in that folder.';

// Where a new session runs.
export const NewPlace = (props: Props): ReactElement => {
  const { all, meant, fresh, folder, repo, wrong, isStill } = props;
  const about = useId();
  const isInFolder = repo.chosen.choice.is === 'none';
  return (
    <>
      <div className="opts" data-kept>
        <label>
          Box
          <select
            value={meant?.box ?? ''}
            disabled={isStill}
            onChange={({ target }) => {
              fresh.box.set(target.value);
            }}
          >
            {all.map(({ box, name, isAwake }) => (
              <option key={box} value={box} disabled={!isAwake && box !== meant?.box}>
                {isAwake ? name : `${name} (away)`}
              </option>
            ))}
          </select>
        </label>
        <NewRepo {...{ fresh, isStill, about }} view={repo} />
        {isInFolder ? (
          <PathField
            {...{ isStill, about }}
            label="Folder, if it matters"
            hint="/home/you/project"
            text={folder}
            isWrong={wrong !== undefined}
            change={fresh.folder.set}
          />
        ) : null}
      </div>
      <output id={about} className={`note${wrong === undefined ? '' : ' bad'}`}>
        <Notes of={[wrong ?? (isInFolder ? folderNote(folder) : undefined), ...repo.notes]} />
      </output>
      {repo.again === undefined ? null : (
        <button type="button" className="btn" onClick={repo.again}>
          Look for the repos again
        </button>
      )}
    </>
  );
};
