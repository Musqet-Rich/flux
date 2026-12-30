import type { ReactElement } from 'react';
import { useState } from 'react';

import type { Asked } from '../details/context-now.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { ClearQuestion } from './ClearQuestion.tsx';

interface Props {
  parts: Pick<AppParts, 'actions'>;
  found: Pick<FoundSession, 'row'>;
  clearing: Asked;
}

// The button that lets the agent begin anew, and one question before it does.
export const ClearContext = ({ parts, found, clearing }: Props): ReactElement => {
  const [isAsking, setAsking] = useState(false);
  const { text, isBad, isAsked } = clearing;
  return (
    <div data-row tabIndex={-1}>
      {isAsking ? (
        <ClearQuestion
          {...{ parts, found }}
          over={() => {
            setAsking(false);
          }}
        />
      ) : (
        <button
          type="button"
          className="btn"
          aria-disabled={isAsked}
          onClick={() => {
            if (!isAsked) setAsking(true);
          }}
        >
          Clear the context
        </button>
      )}
      <output className={isBad ? 'small bad' : 'small muted'}>{text}</output>
    </div>
  );
};
