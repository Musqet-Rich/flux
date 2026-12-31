import type { PullRequest } from '@flux/protocol';

import { sessionRows } from '../answers/session-rows.ts';
import { settledByHand } from '../answers/settled-by-hand.ts';
import type { LogStore } from '../log/log-store.ts';

export interface WatchedSession {
  readonly session: string;
  // All that it has, also those that are not open any more.
  readonly pullRequests: readonly PullRequest[];
}

// What became of one of a session: how it stands now, also what the session waits for, and what the session is
// told if there is news.
export interface Became {
  readonly now: PullRequest;
  readonly told?: string | undefined;
}

const isOpen = ({ state }: PullRequest): boolean => state === 'open';
const isWaitedFor = ({ waits }: PullRequest): boolean => waits;

// The sessions of this box whose pull requests are looked at: those with an open one that are not
// deleted, nor settled by hand (4-session-life, 2.3). It goes by the log alone, so a restart changes
// nothing, and a new message to a settled session is all it takes to look again. `areLeft`: instead, those
// that are not looked at any more and still wait for one.
export const watchedSessions = (log: LogStore, box: string, areLeft = false): WatchedSession[] => {
  const some = log
    .values('session.state')
    .filter(({ body }) => body.pullRequests?.some(areLeft ? isWaitedFor : isOpen) === true);
  return some.flatMap(({ session = '' }) => {
    const [row] = sessionRows(log, session);
    if (row?.owner !== box) return [];
    const isLeft = (row.deleted ?? undefined) !== undefined || settledByHand(row) !== undefined;
    return isLeft === areLeft ? [{ session, pullRequests: row.state?.pullRequests ?? [] }] : [];
  });
};
