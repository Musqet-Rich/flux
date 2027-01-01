import type { ReactElement } from 'react';
import { useState } from 'react';

import { Icon } from './Icon.tsx';

const said = { copied: 'Copied', failed: 'Not copied' } as const;
const icons = { ready: 'copy', copied: 'done', failed: 'warning' } as const;

interface Props {
  // What is copied, as it is now.
  of: unknown;
  read: () => string;
  // What the button is called until it was pressed.
  label: string;
}

export const CopyButton = ({ of, read, label }: Props): ReactElement => {
  const [state, setState] = useState<{ is: 'copied' | 'failed'; of: unknown }>();
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(read());
      setState({ is: 'copied', of });
    } catch {
      setState({ is: 'failed', of });
    }
  };
  // Not true any more of something that has gone on since.
  const now = state !== undefined && state.of === of ? state.is : 'ready';
  return (
    <button
      type="button"
      className="btn"
      aria-label={now === 'ready' ? label : said[now]}
      onClick={() => void copy()}
    >
      <Icon name={icons[now]} />
      {/* A name that changes is not read out by itself. That it did not work has to be seen too. */}
      <span className={now === 'failed' ? undefined : 'unseen'} aria-live="polite">
        {now === 'ready' ? '' : said[now]}
      </span>
    </button>
  );
};
