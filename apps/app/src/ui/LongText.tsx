import type { ReactElement } from 'react';

import type { Words } from '../chat/chat-items.ts';
import { reasonOf } from '../chat/reason-of.ts';
import type { ReadWhole } from '../hooks/useWholeText.ts';
import { useWholeText } from '../hooks/useWholeText.ts';
import { PlainText } from './PlainText.tsx';

// A text that may have been too long for an entry. The rest comes when it is asked for.
export const LongText = ({ words, read }: { words: Words; read: ReadWhole }): ReactElement => {
  const { text, state, code, load } = useWholeText(words, read);
  return (
    <>
      <PlainText text={text} />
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
};
