import type { ReactElement } from 'react';
import { useId } from 'react';

import { useDirectorPick } from '../hooks/useDirectorPick.ts';
import { useSettledTap } from '../hooks/useSettledTap.ts';
import { useWindow } from '../hooks/useWindow.ts';
import type { AppParts } from '../page/app-parts.ts';
import { OptField } from './OptField.tsx';

interface Props {
  parts: Pick<AppParts, 'connection' | 'places' | 'fresh' | 'navigation'>;
  close: () => void;
}

// Chooses among the sessions there are which is the Director, or that none is, or opens a new one.
export const ChooseDirector = ({ parts, close }: Props): ReactElement => {
  const element = useWindow('nav h2');
  const id = useId();
  const { options, value, pick, act, open, about, action } = useDirectorPick(parts);
  const { take, hears } = useSettledTap(`${action} ${about}`);
  return (
    <dialog ref={element} className="asked" aria-labelledby={id} onClose={close}>
      <h2 id={id}>Choose the Director</h2>
      <div className="opts">
        <OptField label="Director" isOff={false} {...{ options, value, pick }} />
      </div>
      <p>
        <output dir="auto">
          {value === undefined ? 'Only a session that reports to nobody can be it.' : about}
        </output>
      </p>
      <div className="acts" {...hears}>
        <button type="button" className="btn" onClick={close}>
          Leave it as it is
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            close();
            open();
          }}
        >
          Open a new one
        </button>
        <button
          type="button"
          className="btn pri"
          disabled={value === undefined}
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
