import type { ReactElement, ReactNode } from 'react';
import { useState } from 'react';

import type { Goal } from '../chat/sought.ts';
import { Icon } from './Icon.tsx';

interface Props {
  // All that it says while it is closed.
  name: string;
  // If the operator looked for what is in it. It opens then, and can be closed again.
  goal: Goal | undefined;
  // Not drawn while it is closed, so that a long chat stays quick.
  children: ReactNode;
}

// A short row in a chat that opens at a press.
export const FoldedRow = ({ name, goal, children }: Props): ReactElement => {
  const [isOpen, setOpen] = useState(goal !== undefined);
  const [soughtLast, setSoughtLast] = useState(goal);
  if (goal !== soughtLast) {
    setSoughtLast(goal);
    if (goal !== undefined) setOpen(true);
  }
  return (
    <div className="act">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => {
          setOpen(!isOpen);
        }}
      >
        <Icon name="chevron" />
        <span className="clamp" dir="auto">
          {name}
        </span>
      </button>
      {isOpen ? <div className="within">{children}</div> : null}
    </div>
  );
};
