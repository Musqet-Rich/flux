import type { PullRequest, PullRequestTrouble } from '@flux/protocol';

import { judgeWait, type WaitEnd, type WaitMemory } from './judge-wait.ts';
import type { Look } from './pull-request-looks.ts';
import { waitWords } from './wait-words.ts';
import type { Became } from './watched-sessions.ts';

export interface WaitNews {
  // `came`: a look at it, or why there was none. Left out: it could not be looked at now, and `last` is what
  // was seen then.
  readonly of: (
    session: string,
    before: PullRequest,
    now: PullRequest,
    seen: { readonly came?: Look | PullRequestTrouble; readonly last?: Look | undefined },
  ) => Became;
}

const longest = 2 * 60 * 60_000;

const ended = (one: PullRequest): PullRequest => ({ ...one, waits: false, wait: null });

// The words say it if there are conflicts, whatever ended the wait.
const knowing = (one: PullRequest, look: Look | undefined): PullRequest =>
  one.conflict && look?.details.hasConflicts === true
    ? { ...one, conflict: { ...one.conflict, told: true } }
    : one;

// Watches the waits of all sessions from one look to the next.
export const waitNews = (time: () => number): WaitNews => {
  const memories = new Map<string, WaitMemory>();
  const endOf = (
    key: string,
    before: PullRequest,
    came: Look | PullRequestTrouble | undefined,
  ): WaitEnd | undefined => {
    if (typeof came === 'string') return came;
    // One from before there was a `wait` waits for whatever comes next.
    const wait = before.wait ?? { since: 0 };
    if (came) {
      const { end, memory } = judgeWait(
        before,
        wait,
        came,
        memories.get(key) ?? { since: wait.since },
      );
      memories.set(key, memory);
      if (end) return end;
    }
    return before.wait && time() - wait.since >= longest ? 'over' : undefined;
  };
  return {
    of: (session, before, now, { came, last }) => {
      const key = `${session} ${before.id}`;
      const end = before.waits ? endOf(key, before, came) : undefined;
      if (end !== undefined || !before.waits) memories.delete(key);
      if (end === undefined) return { now };
      const look = typeof came === 'object' ? came : last;
      return { now: knowing(ended(now), look), told: waitWords(end, before, now, look) };
    },
  };
};
