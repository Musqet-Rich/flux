import type { ReactElement } from 'react';
import { useId } from 'react';

import { useSettledTap } from '../hooks/useSettledTap.ts';
import { useWindow } from '../hooks/useWindow.ts';

interface Props {
  title: string;
  // What it does to the sessions there are.
  about: string;
  action: string;
  act: () => void;
  close: () => void;
}

// Asked once before another session is the Director, or none is.
export const DirectorAsked = ({ title, about, action, act, close }: Props): ReactElement => {
  const element = useWindow('.details h2');
  const id = useId();
  const { take, hears } = useSettledTap(`${title} ${about}`);
  return (
    <dialog ref={element} className="asked" aria-labelledby={id} onClose={close}>
      <h2 id={id} dir="auto">
        {title}
      </h2>
      <p dir="auto">{about}</p>
      <div className="acts" {...hears}>
        <button type="button" className="btn" onClick={close}>
          Leave it as it is
        </button>
        <button
          type="button"
          className="btn pri"
          onClick={() => {
            take(() => {
              act();
              close();
            });
          }}
        >
          {action}
        </button>
      </div>
    </dialog>
  );
};
