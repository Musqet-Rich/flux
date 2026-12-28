import type { ReactElement } from 'react';

import { useWatched } from '../hooks/useWatched.ts';
import type { InboxPlaces } from '../list/inbox-places.ts';
import { Icon } from './Icon.tsx';

// What came of the last changes, with a way back.
export const Toast = ({ places }: { places: InboxPlaces }): ReactElement => (
  <output className="toasts">
    {useWatched(places.notices).map((notice) => (
      <div key={notice.text} className="toast">
        <span>{notice.text}</span>
        {notice.undo === undefined ? null : (
          <button type="button" className="toast-undo" onClick={notice.undo}>
            Undo
          </button>
        )}
        <button
          type="button"
          className="ico"
          aria-label="Close"
          onClick={() => {
            places.dismiss(notice);
          }}
        >
          <Icon name="cross" />
        </button>
      </div>
    ))}
  </output>
);
