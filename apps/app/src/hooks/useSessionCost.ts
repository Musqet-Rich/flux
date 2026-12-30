import type { Requests } from '@flux/protocol';
import { useEffect, useState } from 'react';

import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';

type Cost = Requests['session.cost']['result'];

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
  useEffect(() => {
    let isWanted = true;
    const load = async (): Promise<void> => {
      if (after === undefined) return;
      try {
        const said = await connection.ask('session.cost', { session });
        if (isWanted) setCost(said);
      } catch {
        // Then what was said before stands.
      }
    };
    void load();
    return () => {
      isWanted = false;
    };
  }, [connection, session, after]);
  return cost;
};
