import type { Requests } from '@flux/protocol';
import { useEffect, useState } from 'react';

import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';

interface Cost {
  said: Requests['session.cost']['result'];
  // Asked once its last turn had ended, so that all that was used is in it.
  isWhole: boolean;
}

// What the open session has cost, asked again whenever a turn begins or ends. Missing as long as no
// box has said it, and one of an earlier 3.0 never does.
export const useSessionCost = (
  { connection }: Pick<AppParts, 'connection'>,
  { row: { session, state } }: FoundSession,
): Cost | undefined => {
  const [cost, setCost] = useState<Cost>();
  const { id, ended } = state?.turn ?? {};
  // Nothing was used before the first turn.
  const after = id === undefined ? undefined : `${id} ${String(ended)}`;
  const isWhole = typeof ended === 'number';
  useEffect(() => {
    let isWanted = true;
    const load = async (): Promise<void> => {
      if (after === undefined) return;
      try {
        const said = await connection.ask('session.cost', { session });
        if (isWanted) setCost({ said, isWhole });
      } catch {
        // Then what was said before stands.
      }
    };
    void load();
    return () => {
      isWanted = false;
    };
  }, [connection, session, after, isWhole]);
  return cost;
};
