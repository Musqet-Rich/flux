import type { ReactElement } from 'react';

import type { Lost } from '../chat/lost-elsewhere.ts';

interface Props {
  lost: readonly Lost[];
  open: (session: string) => void;
  dismiss: (command: string) => void;
}

// What was asked in another session and did not work. It is here because that session may have been
// left since, or deleted.
export const LostList = ({ lost, open, dismiss }: Props): ReactElement | null =>
  lost.length === 0 ? null : (
    <ul className="lost" aria-label="Not done">
      {lost.map(({ id, session, title, text, note }) => (
        <li key={id}>
          <div className="grow">
            {title === undefined ? null : (
              <button
                type="button"
                className="link ell"
                dir="auto"
                onClick={() => {
                  open(session);
                }}
              >
                {title}
              </button>
            )}
            {text === undefined ? null : (
              <p className="small ell" dir="auto">
                {text}
              </p>
            )}
            <output className="small bad">{note}</output>
          </div>
          <button
            type="button"
            className="btn"
            onClick={() => {
              dismiss(id);
            }}
          >
            Dismiss
          </button>
        </li>
      ))}
    </ul>
  );
