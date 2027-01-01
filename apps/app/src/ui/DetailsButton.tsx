import type { ReactElement } from 'react';

import { useDetails } from '../hooks/useDetails.ts';
import type { AppParts } from '../page/app-parts.ts';
import { Icon } from './Icon.tsx';

// Shows what there is to know and to change of a session.
export const DetailsButton = ({ parts }: { parts: AppParts }): ReactElement => {
  const { isShown, isBeside, toggle } = useDetails(parts);
  return (
    <button
      type="button"
      className="btn"
      aria-label="Details"
      aria-expanded={isBeside ? isShown : undefined}
      data-focus="details"
      onClick={toggle}
    >
      <Icon name="panel" />
    </button>
  );
};
