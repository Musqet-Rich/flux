import type { ReactElement } from 'react';
import { useState } from 'react';

const labels = { ready: 'Copy', copied: 'Copied', failed: 'Not copied' } as const;

// Code as it was written, with a button that copies it.
export const CodeBlock = ({ language, text }: { language: string; text: string }): ReactElement => {
  const [state, setState] = useState<{ is: 'copied' | 'failed'; text: string }>();
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setState({ is: 'copied', text });
    } catch {
      setState({ is: 'failed', text });
    }
  };
  // Not true any more of code that has gone on since.
  const now = state?.text === text ? state.is : 'ready';
  return (
    <div className="cb">
      <div className="small muted">
        <span className="ell">{language === '' ? 'text' : language}</span>
        <button
          type="button"
          className="btn"
          aria-label={now === 'ready' ? 'Copy code' : undefined}
          aria-live="polite"
          onClick={() => void copy()}
        >
          {labels[now]}
        </button>
      </div>
      {/* Reached with the keys, as it scrolls to the side. */}
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <section className="wide" aria-label="Code" tabIndex={0}>
        <pre className="code">
          <code>{text}</code>
        </pre>
      </section>
    </div>
  );
};
