import type { ReactElement } from 'react';
import { useContext, useState } from 'react';

import type { WholeText } from '../hooks/useWholeText.ts';
import { copyContext } from '../page/copy-context.ts';
import { Icon } from './Icon.tsx';

// Copies a message as it was written. One that was cut is loaded first, so it is all of it or nothing.
export const CopyMessage = ({ all }: Pick<WholeText, 'all'>): ReactElement | null => {
  const copy = useContext(copyContext);
  const [isLoading, setLoading] = useState(false);
  if (copy === undefined) return null;
  const press = async (at: Element): Promise<void> => {
    setLoading(typeof all !== 'string');
    await copy(all, at);
    setLoading(false);
  };
  return (
    <button
      type="button"
      className="ico"
      aria-label="Copy message"
      title="Copy message"
      aria-disabled={isLoading}
      onClick={({ currentTarget }) => {
        if (!isLoading) void press(currentTarget);
      }}
    >
      <Icon name="copy" />
    </button>
  );
};
