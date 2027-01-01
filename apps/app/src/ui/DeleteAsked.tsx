import type { ReactElement } from 'react';
import { useId } from 'react';

import { useSettledTap } from '../hooks/useSettledTap.ts';
import { useWindow } from '../hooks/useWindow.ts';

interface Props {
  title: string;
  remove: () => void;
  close: () => void;
  // What gets the focus then, if the button that it was asked with is gone.
  back?: string | undefined;
}

// Asked once before a session is deleted. That can be undone, but only for a while.
export const DeleteAsked = ({ title, remove, close, back }: Props): ReactElement => {
  const element = useWindow('nav h2', back);
  const id = useId();
  const { take, hears } = useSettledTap(title);
  return (
    <dialog ref={element} className="asked" aria-labelledby={id} onClose={close}>
      <h2 id={id} dir="auto">
        Delete “{title.trim() === '' ? 'No title' : title}”?
      </h2>
      <p>
        Its agent is stopped, and messages that wait are not sent. For 7 days you can bring it back,
        from “Recently deleted” at the end of your list.
      </p>
      <p>
        After that it is gone for good on all your boxes: the messages, the files in them and the
        details. Its worktree goes too, unless work in it would be lost.
      </p>
      <div className="acts" {...hears}>
        <button type="button" className="btn" onClick={close}>
          Keep it
        </button>
        <button
          type="button"
          className="btn bad"
          onClick={() => {
            take(() => {
              remove();
              close();
            });
          }}
        >
          Delete
        </button>
      </div>
    </dialog>
  );
};
