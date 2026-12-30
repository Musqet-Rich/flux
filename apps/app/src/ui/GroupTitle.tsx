import type { ReactElement, ReactNode } from 'react';

import { Icon } from './Icon.tsx';

interface Props {
  id: string;
  title: string;
  count: number;
  isHot?: boolean;
  // For a part that can be folded.
  fold?: { isOpen: boolean; toggle: () => void } | undefined;
}

// The title of a part of the list, with how many are in it.
export const GroupTitle = ({ id, title, count, isHot = false, fold }: Props): ReactElement => {
  const heading: ReactNode = (
    <>
      {title} <span>{count}</span>
    </>
  );
  return (
    <h2 id={id} className={`gh${isHot ? ' hot' : ''}`} tabIndex={-1}>
      {fold === undefined ? (
        heading
      ) : (
        <button type="button" aria-expanded={fold.isOpen} onClick={fold.toggle}>
          <Icon name="chevron" />
          {heading}
        </button>
      )}
    </h2>
  );
};
