import type { PullRequest } from '@flux/protocol';

import { sessionRows } from '../answers/session-rows.ts';
import { settledByHand } from '../answers/settled-by-hand.ts';
import type { LogStore } from '../log/log-store.ts';

export interface WatchedSession {
  readonly session: string;
  // All that it has, also those that are not open any more.
  readonly pullRequests: readonly PullRequest[];
}

// The sessions of this box whose pull requests are looked at: those with an open one that are not
// deleted, nor settled by hand (4-session-life, 2.3). It goes by the log alone, so a restart changes
// nothing, and a new message to a settled session is all it takes to look again.
export const watchedSessions = (log: LogStore, box: string): WatchedSession[] => {
  const withOpen = log
    .values('session.state')
    .filter(({ body }) => body.pullRequests?.some(({ state }) => state === 'open') === true);
  return withOpen.flatMap(({ session = '' }) => {
    const [row] = sessionRows(log, session);
    const isWatched =
      row?.owner === box &&
      (row.deleted ?? undefined) === undefined &&
      settledByHand(row) === undefined;
    return isWatched ? [{ session, pullRequests: row.state?.pullRequests ?? [] }] : [];
  });
};
