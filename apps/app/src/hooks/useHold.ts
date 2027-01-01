import { useState } from 'react';

import type { InboxOptions } from '../list/inbox.ts';
import type { HeldPlace, Hold } from '../list/next-hold.ts';
import { nextHold } from '../list/next-hold.ts';
import { useListBusy } from './useListBusy.ts';

// Where the session that is open is in the list, until another is opened or it is let go.
export const useHold = (
  session: string | undefined,
  place: HeldPlace | undefined,
  isFree: boolean,
): { hold: InboxOptions['hold']; release: () => void } => {
  const { isBusy, rest } = useListBusy();
  const [before, setHold] = useState<Hold>();
  const hold = nextHold(before, session, place, { isFree, isBusy });
  // React draws again at once with the new one, before anything is seen.
  if (hold !== before) setHold(hold);
  return {
    hold: hold?.shown === undefined ? undefined : { session: hold.session, ...hold.shown },
    release: () => {
      if (hold !== undefined) setHold({ ...hold, isReleased: true });
      // What the operator chose is done at once.
      rest();
    },
  };
};
