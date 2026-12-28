import { useState } from 'react';

import type { InboxOptions } from '../list/inbox.ts';
import type { HeldPlace, Hold } from '../list/next-hold.ts';
import { nextHold } from '../list/next-hold.ts';

// Holds the session that is on screen where it was, until another is opened or it is let go.
export const useHold = (
  session: string | undefined,
  place: HeldPlace | undefined,
): { hold: InboxOptions['hold']; release: () => void } => {
  const [before, setHold] = useState<Hold>();
  const hold = nextHold(before, session, place);
  // React draws again at once with the new one, before anything is seen.
  if (hold !== before) setHold(hold);
  return {
    hold:
      hold?.place === undefined || hold.isReleased
        ? undefined
        : { session: hold.session, standing: hold.place.standing, since: hold.place.since },
    release: () => {
      if (hold !== undefined) setHold({ ...hold, isReleased: true });
    },
  };
};
