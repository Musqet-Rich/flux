import { useState } from 'react';

import type { InboxOptions } from '../list/inbox.ts';
import type { Hold } from '../list/next-hold.ts';
import { nextHold } from '../list/next-hold.ts';
import type { Standing } from '../list/standing.ts';

// Holds the session that is on screen where it was, until another is opened or it is let go.
export const useHold = (
  session: string | undefined,
  standing: Standing | undefined,
): { hold: InboxOptions['hold']; release: () => void } => {
  const [before, setHold] = useState<Hold>();
  const hold = nextHold(before, session, standing);
  // React draws again at once with the new one, before anything is seen.
  if (hold !== before) setHold(hold);
  return {
    hold:
      hold?.standing === undefined || hold.isReleased
        ? undefined
        : { session: hold.session, standing: hold.standing },
    release: () => {
      if (hold !== undefined) setHold({ ...hold, isReleased: true });
    },
  };
};
