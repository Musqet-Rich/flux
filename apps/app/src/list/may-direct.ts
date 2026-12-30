import type { SessionRow } from '@flux/protocol';
import { teamRole } from '@flux/protocol';

import { openUnder } from './open-under.ts';

// The sessions that could be made the Director, the one that was at work last first. `now`: the one that
// is it.
export const mayDirect = (
  all: readonly SessionRow[],
  now: SessionRow | undefined,
): readonly SessionRow[] =>
  all
    .filter(
      (row) =>
        typeof row.reportsTo !== 'string' &&
        row.session !== now?.session &&
        row.unlisted !== true &&
        openUnder.isOpen(row) &&
        teamRole.mayHold(row.agent, 'director'),
    )
    .toSorted((a, b) => b.active - a.active);
