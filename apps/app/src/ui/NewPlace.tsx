import type { ReactElement } from 'react';
import { useId } from 'react';

import type { BoxChoice } from '../new/box-choices.ts';
import type { NewSession } from '../new/new-session.ts';

interface Props {
  all: readonly BoxChoice[];
  meant: BoxChoice | undefined;
  fresh: Pick<NewSession, 'box' | 'folder'>;
  folder: string;
  // What is wrong with the folder.
  wrong: string | undefined;
  isStill: boolean;
}

// Where a new session runs.
export const NewPlace = ({ all, meant, fresh, folder, wrong, isStill }: Props): ReactElement => {
  const note = useId();
  return (
    <>
      <div className="opts">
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
        <label>
          Folder, if it matters
          <input
            type="text"
            value={folder}
            readOnly={isStill}
            placeholder="/home/you/project"
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            aria-invalid={wrong !== undefined}
            aria-describedby={note}
            onChange={({ target }) => {
              fresh.folder.set(target.value);
            }}
          />
        </label>
      </div>
      <output id={note} className={`note${wrong === undefined ? '' : ' bad'}`}>
        {wrong ??
          (folder.trim() === ''
            ? 'Starts in the folder above your repos.'
            : 'Starts in that folder.')}
      </output>
    </>
  );
};
