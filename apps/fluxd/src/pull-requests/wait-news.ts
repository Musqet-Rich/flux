import type { PullRequest, PullRequestTrouble } from '@flux/protocol';

import { judgeWait, type WaitEnd, type WaitMemory } from './judge-wait.ts';
import type { Look } from './pull-request-looks.ts';
import { waitWords } from './wait-words.ts';

export interface WaitNews {
  // What a session is told of one that it has, and with that its wait is over. Nothing if it does not
  // wait, or goes on waiting. `came`: a look at it, or why there was none. Left out: it could not be looked
  // at now, and `last` is what was seen then.
  readonly of: (
    session: string,
    before: PullRequest,
    now: PullRequest,
    seen: { readonly came?: Look | PullRequestTrouble; readonly last?: Look | undefined },
  ) => string | undefined;
}

const longest = 2 * 60 * 60_000;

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
      const look = typeof came === 'object' ? came : last;
      return end === undefined ? undefined : waitWords(end, before, now, look);
    },
  };
};
