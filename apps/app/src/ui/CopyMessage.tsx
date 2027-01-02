import type { ReactElement } from 'react';

import { useCopying } from '../hooks/useCopying.ts';
import type { WholeText } from '../hooks/useWholeText.ts';
import { Icon } from './Icon.tsx';

// Copies a message as it was written. One that was cut is loaded first, so it is all of it or nothing.
export const CopyMessage = ({ all }: Pick<WholeText, 'all'>): ReactElement | null => {
  const copying = useCopying(all);
  if (copying === undefined) return null;
  return (
    <button
      type="button"
      className="ico"
      aria-label="Copy message"
      aria-disabled={copying.isLoading}
      onClick={copying.press}
    >
      <Icon name="copy" />
    </button>
  );
};
