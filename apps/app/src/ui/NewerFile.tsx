import type { ReactElement } from 'react';

// Said of a file that is read while it changes on its box.
export const NewerFile = ({ show }: { show: () => void }): ReactElement => (
  <span className="reading news">
    <span className="grow small">This file has changed since you opened it.</span>
    <button type="button" className="btn" onClick={show}>
      Show the newest
    </button>
  </span>
);
