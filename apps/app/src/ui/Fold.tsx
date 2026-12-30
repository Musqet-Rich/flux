import type { ReactElement, ReactNode } from 'react';

import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { Icon } from './Icon.tsx';

interface Props {
  parts: Pick<AppParts, 'panel'>;
  name: string;
  // What is in it, in a few words, while it is closed.
  about: string;
  children: ReactNode;
}

// A part of the details that opens at a press.
export const Fold = ({ parts: { panel }, name, about, children }: Props): ReactElement => {
  const { folds } = useWatched(panel);
  const isOpen = folds.includes(name);
  return (
    <div>
      <button
        type="button"
        className="fold"
        aria-expanded={isOpen}
        onClick={() => {
          panel.change({ folds: isOpen ? folds.filter((one) => one !== name) : [...folds, name] });
        }}
      >
        <Icon name="chevron" />
        <b>{name}</b>
        {isOpen ? null : (
          <span className="small muted ell" dir="auto">
            {about}
          </span>
        )}
      </button>
      {isOpen ? <div className="foldin">{children}</div> : null}
    </div>
  );
};
