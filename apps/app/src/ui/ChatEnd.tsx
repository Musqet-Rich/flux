import type { ReactElement } from 'react';

import { useSessionContext } from '../hooks/useSessionContext.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { ClearQuestion } from './ClearQuestion.tsx';
import { SessionWaits } from './SessionWaits.tsx';

interface Props {
  found: FoundSession;
  parts: Pick<AppParts, 'actions' | 'answers' | 'clock' | 'connection' | 'places'>;
  hasQueue: boolean;
  // The operator typed what clears the context at a terminal.
  isClearing: boolean;
  cleared: () => void;
  // The session no longer has to stay where it was in the list.
  released: () => void;
}

// Puts a session that is over away, or brings it back.
const Settle = ({
  parts: { places },
  found,
  hasQueue,
  released,
}: Pick<Props, 'parts' | 'found' | 'hasQueue' | 'released'>): ReactElement | null => {
  const { row, standing, stands, canPutAway } = found;
  if (
    !canPutAway ||
    row.state?.doing === 'compact' ||
    (standing !== 'finished' && standing !== 'settled')
  )
    return null;
  const isSettled = standing === 'settled';
  return (
    <div className="fin">
      <span className="grow">
        {/* What is still in its queue is something to do. */}
        {isSettled || hasQueue ? `${stands}.` : `${stands}. Nothing more to do here?`}
      </span>
      <button
        type="button"
        className="btn"
        onClick={() => {
          if (isSettled) places.bringBack(row);
          else places.settle(row);
          released();
        }}
      >
        {isSettled ? 'Bring back' : 'Settle'}
      </button>
    </div>
  );
};

// That compacting was asked for, as long as it waits for the turn.
const Compacts = ({ parts, found }: Pick<Props, 'parts' | 'found'>): ReactElement | null => {
  const { text, isAsked } = useSessionContext(parts, found).compacting;
  const { session, state } = found.row;
  return (state?.afterTurn?.compact ?? null) === null ? null : (
    <div className="fin" data-row tabIndex={-1}>
      <span className="grow">
        Compacts its context after this turn.{' '}
        <output className="small muted">{isAsked ? text : ''}</output>
      </span>
      <button
        type="button"
        className="btn"
        aria-disabled={isAsked}
        onClick={() => {
          if (!isAsked) parts.actions.compact(session, { wanted: false });
        }}
      >
        Do not compact
      </button>
    </div>
  );
};

// That the context is to be cleared, while its box does not have that. If it does not work, that is said
// with all else that failed. A session whose context is full says it at its button.
const Clears = ({ parts, found }: Pick<Props, 'parts' | 'found'>): ReactElement => {
  const { text, isAsked } = useSessionContext(parts, found).clearing;
  const isSaid = isAsked && found.row.state?.why !== 'context_full';
  return (
    <output className="small muted">{isSaid ? `Clear the context: ${String(text)}` : ''}</output>
  );
};

// Below the messages: what the session waits for, or what to do once it is over.
export const ChatEnd = (props: Props): ReactElement => {
  const { parts, found, hasQueue, isClearing, cleared, released } = props;
  return (
    <>
      <SessionWaits {...{ parts, found, hasQueue }} />
      <Compacts {...{ parts, found }} />
      {isClearing ? (
        <section className="why" aria-label="Clear the context" data-row tabIndex={-1}>
          <ClearQuestion {...{ parts, found }} over={cleared} />
        </section>
      ) : null}
      <Clears {...{ parts, found }} />
      <Settle {...{ parts, found, hasQueue, released }} />
    </>
  );
};
