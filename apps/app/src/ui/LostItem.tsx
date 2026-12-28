import type { ReactElement } from 'react';
import { useState } from 'react';

import type { Lost } from '../chat/lost-elsewhere.ts';

interface Props {
  one: Lost;
  open: (session: string) => void;
  dismiss: (command: string) => void;
}

// More than this may not fit in the one line there is for it on a small phone.
const short = 24;

const LostText = ({ text }: { text: string }): ReactElement => {
  const [isOpen, setOpen] = useState(false);
  const isCut = text.length > short || text.includes('\n');
  return (
    <>
      <p className={`small ${isOpen ? 'words' : 'ell'}`} dir="auto">
        {text}
      </p>
      {isCut ? (
        <button
          type="button"
          className="link small"
          aria-expanded={isOpen}
          onClick={() => {
            setOpen(!isOpen);
          }}
        >
          {isOpen ? 'Show less' : 'Show all of it'}
        </button>
      ) : null}
    </>
  );
};

// One thing that did not work. The text of a message can be read and copied here, as its session
// may be gone.
export const LostItem = ({ one, open, dismiss }: Props): ReactElement => {
  const { id, session, title, text, note } = one;
  return (
    <li data-row tabIndex={-1}>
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
        {text === undefined ? null : <LostText text={text} />}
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
  );
};
