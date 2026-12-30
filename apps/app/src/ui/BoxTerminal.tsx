import type { ReactElement } from 'react';
import { useId, useState } from 'react';

import { useTerminal } from '../hooks/useTerminal.ts';
import type { AppParts } from '../page/app-parts.ts';
import { Terminal } from './Terminal.tsx';

interface Props {
  parts: AppParts;
  box: string;
  name: string;
}

const OpenTerminal = ({ parts, box, name }: Props): ReactElement => (
  <Terminal {...useTerminal(parts, { box }, { name })} name={name} />
);

// The terminal of the box itself, in the folder where its repos are. What was said stays when it is closed.
export const BoxTerminal = (props: Props): ReactElement => {
  const [isOpen, setIsOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button
        type="button"
        className="btn"
        aria-expanded={isOpen}
        aria-controls={id}
        onClick={() => {
          setIsOpen(!isOpen);
        }}
      >
        {isOpen ? 'Close terminal' : 'Open terminal'}
      </button>
      <div id={id} className="box-terminal" hidden={!isOpen}>
        {isOpen ? <OpenTerminal {...props} /> : null}
      </div>
    </>
  );
};
