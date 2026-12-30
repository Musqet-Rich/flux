import type { SessionsView } from '../connection/session-list.ts';
import type { DeletedSession } from './deleted-sessions.ts';
import { deletedSessions } from './deleted-sessions.ts';
import type { PutRows } from './with-put.ts';
import { withPut } from './with-put.ts';

export interface ShownSessions extends SessionsView {
  // Those that others report to.
  leads: ReadonlySet<string>;
  deleted: readonly DeletedSession[];
}

// The list with what was just put somewhere by hand, and by themselves those that were deleted,
// which a box keeps for a while. `now` is by the clock of the box.
export const shownSessions = (view: SessionsView, put: PutRows, now: number): ShownSessions => {
  const sessions = withPut(
    view.sessions.filter(({ deleted }) => typeof deleted !== 'number'),
    put,
  );
  const leads = sessions.flatMap(({ reportsTo }) =>
    typeof reportsTo === 'string' ? [reportsTo] : [],
  );
  return { ...view, sessions, leads: new Set(leads), deleted: deletedSessions(view.sessions, now) };
};
