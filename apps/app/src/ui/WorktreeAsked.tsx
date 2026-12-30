import type { SessionRow } from '@flux/protocol';
import type { ReactElement } from 'react';
import { useId } from 'react';

import { lookText } from '../details/look-text.ts';
import { useSettledTap } from '../hooks/useSettledTap.ts';
import { useWindow } from '../hooks/useWindow.ts';
import { useWorktreeLook } from '../hooks/useWorktreeLook.ts';
import type { AppParts } from '../page/app-parts.ts';
import { IgnoredFiles } from './IgnoredFiles.tsx';

interface Props {
  parts: Pick<AppParts, 'connection'>;
  row: SessionRow;
  remove: () => void;
  close: () => void;
}

// Asked before a worktree is removed. Its box says first whether it may be, and what goes with it.
export const WorktreeAsked = ({ parts, row, remove, close }: Props): ReactElement => {
  const look = useWorktreeLook(parts, row);
  const element = useWindow('nav h2');
  const id = useId();
  const { take, hears } = useSettledTap(look.state);
  const pressed = (): void => {
    remove();
    close();
  };
  return (
    <dialog ref={element} className="asked" aria-labelledby={id} onClose={close}>
      <h2 id={id}>Remove the worktree?</h2>
      <output>{lookText(look)}</output>
      {look.state === 'free' ? (
        <>
          <p>
            Its folder is deleted. Its branch <code dir="auto">{row.state?.branch}</code> stays in
            the repo, and the next message makes a new worktree.
          </p>
          <IgnoredFiles first={look.ignored} count={look.count} />
        </>
      ) : null}
      <div className="acts" {...hears}>
        <button type="button" className="btn" onClick={close}>
          {look.state === 'free' ? 'Keep it' : 'Close'}
        </button>
        {look.state === 'free' ? (
          <button
            type="button"
            className="btn bad"
            onClick={() => {
              take(pressed);
            }}
          >
            Remove
          </button>
        ) : null}
      </div>
    </dialog>
  );
};
