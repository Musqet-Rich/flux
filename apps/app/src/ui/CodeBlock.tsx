import type { ReactElement } from 'react';

import { copyStops } from '../page/copy-stops.ts';
import { CodeText } from './CodeText.tsx';
import { CopyButton } from './CopyButton.tsx';

// Code as it was written, with a button that copies it. What cannot be seen in it has a mark here, and is
// copied as it is: code that was changed on the way would be other code than this, and nobody would know.
export const CodeBlock = ({ language, text }: { language: string; text: string }): ReactElement => (
  <div className="cb">
    <div ref={copyStops.row} className="small muted">
      <span className="ell">{language === '' ? 'text' : language}</span>
      <CopyButton of={text} read={() => text} label="Copy code" />
    </div>
    {/* Reached with the keys, as it scrolls to the side. */}
    {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
    <section className="wide" aria-label="Code" tabIndex={0}>
      <pre className="code">
        <code>
          <CodeText text={text} />
        </code>
      </pre>
    </section>
  </div>
);
