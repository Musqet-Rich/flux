import type { ReactElement } from 'react';
import { useState } from 'react';

const labels = { ready: 'Copy', copied: 'Copied', failed: 'Not copied' } as const;

interface Props {
  // What is copied, as it is now.
  of: unknown;
  read: () => string;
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
      aria-label={now === 'ready' ? label : undefined}
      aria-live="polite"
      onClick={() => void copy()}
    >
      {labels[now]}
    </button>
  );
};
