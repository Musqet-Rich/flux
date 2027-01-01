import type { ReactElement } from 'react';
import { useId } from 'react';

import { useRename } from '../hooks/useRename.ts';
import { useWindow } from '../hooks/useWindow.ts';
import { moreButton } from '../page/more-button.ts';
import { NewName } from './NewName.tsx';

interface Props extends Pick<Parameters<typeof useRename>[0], 'row' | 'naming'> {
  close: () => void;
}

// Asks for the new name of a session. Enter saves it, and it stays open until the box has it.
export const RenameAsked = ({ row, naming, close }: Props): ReactElement => {
  const element = useWindow('nav h2', moreButton(row.session));
  const id = useId();
  const { title, type, save, isSaving, why } = useRename({ row, naming, done: close });
  return (
    <dialog ref={element} className="asked" aria-labelledby={id} onClose={close}>
      <form
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <h2 id={id}>Rename this session</h2>
        <NewName {...{ title, type, why, isSaving }} />
        <div className="acts">
          <button type="button" className="btn" onClick={close}>
            {isSaving ? 'Close' : 'Leave it as it is'}
          </button>
          <button type="submit" className="btn pri" aria-disabled={isSaving}>
            Save
          </button>
        </div>
      </form>
    </dialog>
  );
};
