import type { SessionRow } from '@flux/protocol';

import type { SessionsView } from '../connection/session-list.ts';
import type { DeletedSession } from './deleted-sessions.ts';
import { deletedSessions } from './deleted-sessions.ts';
import type { PutRows } from './with-put.ts';
import { withPut } from './with-put.ts';

export interface ShownSessions extends SessionsView {
  // The one that is open may be one that was settled so long ago that the list lacks it.
  known: readonly SessionRow[];
  // Those that others report to.
  leads: ReadonlySet<string>;
  deleted: readonly DeletedSession[];
}

// The list with what was just put somewhere by hand, and by themselves those that were deleted,
// which a box keeps for a while. `now` is by the clock of the box.
export const shownSessions = (view: SessionsView, put: PutRows, now: number): ShownSessions => {
  const known = withPut(
    view.sessions.filter(({ deleted }) => typeof deleted !== 'number'),
    put,
  );
  const sessions = known.filter(({ unlisted }) => unlisted !== true);
  const leads = sessions.flatMap(({ reportsTo }) =>
    typeof reportsTo === 'string' ? [reportsTo] : [],
  );
  const deleted = deletedSessions(view.sessions, now);
  return { ...view, sessions, known, leads: new Set(leads), deleted };
};
