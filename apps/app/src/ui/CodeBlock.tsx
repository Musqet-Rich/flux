import type { ReactElement } from 'react';

import { CopyButton } from './CopyButton.tsx';

// Code as it was written, with a button that copies it.
export const CodeBlock = ({ language, text }: { language: string; text: string }): ReactElement => (
  <div className="cb">
    <div className="small muted">
      <span className="ell">{language === '' ? 'text' : language}</span>
      <CopyButton of={text} read={() => text} label="Copy code" />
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
