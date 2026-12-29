import type { ReactElement } from 'react';

import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { SessionWaits } from './SessionWaits.tsx';

interface Props {
  found: FoundSession;
  parts: Pick<AppParts, 'actions' | 'answers' | 'clock' | 'connection' | 'places'>;
  hasQueue: boolean;
  // The session no longer has to stay where it was in the list.
  released: () => void;
}

// Puts a session that is over away, or brings it back.
const Settle = ({
  parts: { places },
  found,
  released,
}: Omit<Props, 'hasQueue'>): ReactElement | null => {
  const { row, standing, stands, canPutAway } = found;
  if (!canPutAway || (standing !== 'finished' && standing !== 'settled')) return null;
  const isSettled = standing === 'settled';
  return (
    <div className="fin">
      <span className="grow">
        {isSettled ? `${stands}.` : `${stands}. Nothing more to do here?`}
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

// Below the messages: what the session waits for, or what to do once it is over.
export const ChatEnd = ({ parts, found, hasQueue, released }: Props): ReactElement => (
  <>
    <SessionWaits {...{ parts, found, hasQueue }} />
    <Settle {...{ parts, found, released }} />
  </>
);
