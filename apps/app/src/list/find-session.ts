import type { SessionRow } from '@flux/protocol';

import type { HeldPlace } from './next-hold.ts';
import { sinceOf } from './since-of.ts';
import type { Judge } from './standing.ts';
import { standing } from './standing.ts';

// The session that is open, and where it belongs in the list.
export interface FoundSession extends HeldPlace {
  row: SessionRow;
}

export const findSession = (
  session: string | undefined,
  all: readonly SessionRow[],
  judge: Judge,
): FoundSession | undefined => {
  const row = all.find((one) => one.session === session);
  return row && { row, standing: standing(row, judge), since: sinceOf(row) };
};
