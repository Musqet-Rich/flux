import type { ReactElement } from 'react';

import type { FoundSession } from '../list/find-session.ts';
import type { InboxPlaces } from '../list/inbox-places.ts';

interface Props {
  found: FoundSession;
  places: Pick<InboxPlaces, 'settle' | 'bringBack'>;
  // The session no longer has to stay where it was in the list.
  released: () => void;
}

// Below a session that is over: puts it away, or brings it back.
export const ChatEnd = ({ found, places, released }: Props): ReactElement | null => {
  const { row, standing, canPutAway } = found;
  if (!canPutAway || (standing !== 'finished' && standing !== 'settled')) return null;
  const isSettled = standing === 'settled';
  return (
    <div className="fin">
      <span className="grow">{isSettled ? 'Settled.' : 'Finished. Nothing more to do here?'}</span>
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
