import type { ReactElement, ReactNode } from 'react';
import { useCallback, useContext, useState } from 'react';

import { openStepsContext } from '../page/open-steps-context.ts';
import { Icon } from './Icon.tsx';

interface Props {
  // As in `OpenSteps`.
  place: string;
  name: ReactNode;
  // Not drawn while it is closed, and nothing that it has loaded is kept then.
  children: ReactNode;
}

// What opens at a press and shows what tools did.
export const StepsFold = ({ place, name, children }: Props): ReactElement => {
  const steps = useContext(openStepsContext);
  const [isOpen, setOpen] = useState(() => steps?.isOpen(place) ?? false);
  const drawn = useCallback(
    (act: HTMLElement | null) => (act === null ? undefined : steps?.drawn(place, act)),
    [steps, place],
  );
  return (
    <div ref={drawn} className="act">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => {
          steps?.pressed(place, !isOpen);
          setOpen(!isOpen);
        }}
      >
        <Icon name="chevron" />
        {name}
      </button>
      {isOpen ? children : null}
    </div>
  );
};
