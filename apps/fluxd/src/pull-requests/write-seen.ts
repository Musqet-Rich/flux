import type { PullRequest } from '@flux/protocol';
import { isDeepStrictEqual } from 'node:util';

import { DiskFullError } from '../log/disk-full-error.ts';
import type { LogStore } from '../log/log-store.ts';
import { sessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import { writeEntries } from '../session/write-entries.ts';
import { pullRequestId } from './pull-request-id.ts';
import { watchedSessions } from './watched-sessions.ts';

export interface WriteSeenParts extends Pick<SessionParts, 'box' | 'live' | 'now'> {
  readonly log: LogStore;
  // Something is wrong with fluxd.
  readonly fault: (error: unknown) => void;
}

// Writes what is new of these pull requests, for each session that has one of them. It goes by the
// log as it is now, as the sessions went on meanwhile. One that cannot be written keeps no other from
// it, and is written after a later look.
export const writeSeen = (
  parts: WriteSeenParts,
  ids: readonly string[],
  changeOf: (id: string, before: PullRequest) => Partial<PullRequest> | undefined,
): void => {
  const changed = (one: PullRequest): PullRequest => {
    const id = ids.find((asked) => pullRequestId.isSame(asked, one.id));
    return one.state === 'open' && id !== undefined ? { ...one, ...changeOf(id, one) } : one;
  };
  for (const { session, pullRequests: before } of watchedSessions(parts.log, parts.box)) {
    const pullRequests = before.map((one) => changed(one));
    if (isDeepStrictEqual(pullRequests, before)) continue;
    try {
      writeEntries(parts, [sessionLog(parts, session).change({ pullRequests })]);
    } catch (error) {
      // The sessions tell the person of a full disk.
      if (!(error instanceof DiskFullError)) parts.fault(error);
    }
  }
};
