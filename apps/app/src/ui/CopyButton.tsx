import type { ReactElement } from 'react';
import { useState } from 'react';

const labels = { ready: 'Copy', copied: 'Copied', failed: 'Not copied' } as const;

interface Props {
  // What it copies, for a screen reader.
  label: string;
  text: string;
}

export const CopyButton = ({ label, text }: Props): ReactElement => {
  const [state, setState] = useState<{ is: 'copied' | 'failed'; text: string }>();
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setState({ is: 'copied', text });
    } catch {
      setState({ is: 'failed', text });
    }
  };
  // Not true any more of a text that has gone on since.
  const now = state?.text === text ? state.is : 'ready';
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
