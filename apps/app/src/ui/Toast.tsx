import type { ReactElement } from 'react';

import { useWatched } from '../hooks/useWatched.ts';
import type { InboxPlaces } from '../list/inbox-places.ts';
import { Icon } from './Icon.tsx';

// What came of the last change, with a way back.
export const Toast = ({ places }: { places: InboxPlaces }): ReactElement => {
  const notice = useWatched(places.notice);
  return (
    <output>
      {notice === null ? null : (
        <div className="toast">
          <span>{notice.text}</span>
          {notice.undo === undefined ? null : (
            <button type="button" className="toast-undo" onClick={notice.undo}>
              Undo
            </button>
          )}
          <button type="button" className="ico" aria-label="Close" onClick={places.dismiss}>
            <Icon name="cross" />
          </button>
        </div>
      )}
    </output>
  );
};
