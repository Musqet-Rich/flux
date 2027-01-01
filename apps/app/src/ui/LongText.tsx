import type { ReactElement } from 'react';

import { reasonOf } from '../chat/reason-of.ts';
import type { WholeText } from '../hooks/useWholeText.ts';
import { Markdown } from './Markdown.tsx';
import { PlainText } from './PlainText.tsx';

// A text that may have been too long for an entry. The rest comes when it is asked for.
export const LongText = ({
  whole: { text, state, code, load },
  isFormatted = false,
}: {
  whole: WholeText;
  // It is an agent's. A person's is shown letter for letter.
  isFormatted?: boolean;
}): ReactElement => (
  <>
    {isFormatted ? <Markdown text={text} /> : <PlainText text={text} />}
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
