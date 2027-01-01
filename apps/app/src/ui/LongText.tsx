import type { ReactElement } from 'react';

import type { Writer } from '../chat/markdown-tree.ts';
import { reasonOf } from '../chat/reason-of.ts';
import type { WholeText } from '../hooks/useWholeText.ts';
import { Markdown } from './Markdown.tsx';
import { PlainText } from './PlainText.tsx';

// A text that may have been too long for an entry. The rest comes when it is asked for.
export const LongText = ({
  whole: { text, state, code, load },
  by,
}: {
  whole: WholeText;
  // Flux's own words have none, and are shown letter for letter.
  by?: Writer;
}): ReactElement => (
  <>
    {by === undefined ? <PlainText text={text} /> : <Markdown {...{ text, by }} />}
    {state === 'whole' ? null : (
      <p className="more small muted">
        <output>
          {state === 'failed'
            ? `The rest could not be loaded: ${reasonOf(code)}.`
            : 'This text is longer.'}
        </output>
        <button type="button" className="btn" aria-disabled={state === 'loading'} onClick={load}>
          {state === 'loading' ? 'Loading' : 'Show all of it'}
        </button>
      </p>
    )}
  </>
);
