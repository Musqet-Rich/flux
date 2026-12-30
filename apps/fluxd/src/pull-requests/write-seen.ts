import type { PullRequest } from '@flux/protocol';
import { isDeepStrictEqual } from 'node:util';

import { DiskFullError } from '../log/disk-full-error.ts';
import type { LogStore } from '../log/log-store.ts';
import { sessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import { writeEntries } from '../session/write-entries.ts';
import { newsItem } from './news-item.ts';
import { pullRequestId } from './pull-request-id.ts';
import { type WatchedSession, watchedSessions } from './watched-sessions.ts';

export interface WriteSeenParts extends Pick<SessionParts, 'box' | 'live' | 'now' | 'newId'> {
  readonly log: LogStore;
  // Something is wrong with fluxd.
  readonly fault: (error: unknown) => void;
  // Something new waits for this session, which may have been at rest since fluxd began.
  readonly poke: (session: string) => void;
}

// What became of one of a session: what is new of it, and if its wait is over, what the session is told.
export interface Became {
  readonly now: PullRequest;
  readonly told?: string | undefined;
}

type BecameOf = (before: PullRequest, session: string) => Became;

// The end of a wait and what is told of it are one write. So neither is there without the other, whenever
// fluxd ends.
const writeOne = (
  parts: WriteSeenParts,
  { session, pullRequests: before }: WatchedSession,
  becameOf: BecameOf,
): void => {
  const became = before.map((one) => becameOf(one, session));
  const pullRequests = became.map(({ now, told }) =>
    told === undefined ? now : { ...now, waits: false, wait: null },
  );
  if (isDeepStrictEqual(pullRequests, before)) return;
  const log = sessionLog(parts, session);
  const news = became.flatMap(({ told }) =>
    told === undefined ? [] : [newsItem(parts.log, log, { id: parts.newId(), text: told })],
  );
  try {
    writeEntries(parts, [log.change({ pullRequests }), ...news]);
  } catch (error) {
    // The sessions tell the person of a full disk.
    if (!(error instanceof DiskFullError)) parts.fault(error);
    return;
  }
  if (news.length > 0) parts.poke(session);
};

// Writes what became of these pull requests, for each session that has one of them. It goes by the
// log as it is now, as the sessions went on meanwhile. One that cannot be written keeps no other from
// it, and is written after a later look.
const write = (parts: WriteSeenParts, ids: readonly string[], becameOf: BecameOf): void => {
  const isAsked = ({ id, state }: PullRequest): boolean =>
    state === 'open' && ids.some((asked) => pullRequestId.isSame(asked, id));
  for (const one of watchedSessions(parts.log, parts.box)) {
    writeOne(parts, one, (before, session) =>
      isAsked(before) ? becameOf(before, session) : { now: before },
    );
  }
};

// Those that nobody looks at any more are not waited for either, and nobody is told.
const endLeft = (parts: WriteSeenParts): void => {
  for (const one of watchedSessions(parts.log, parts.box, true)) {
    writeOne(parts, one, (before) => ({
      now: before.waits ? { ...before, waits: false, wait: null } : before,
    }));
  }
};

export const writeSeen = { write, endLeft };
