import type { SessionsView } from '../connection/session-list.ts';

export interface ShownSessions extends SessionsView {
  // Those that others report to.
  leads: ReadonlySet<string>;
}

// The list without those that were deleted, which a box keeps for a while.
export const shownSessions = (view: SessionsView): ShownSessions => {
  const sessions = view.sessions.filter(({ deleted }) => typeof deleted !== 'number');
  const leads = sessions.flatMap(({ reportsTo }) =>
    typeof reportsTo === 'string' ? [reportsTo] : [],
  );
  return { ...view, sessions, leads: new Set(leads) };
};
