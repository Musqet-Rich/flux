import { sessionRows } from '../answers/session-rows.ts';
import { settledByHand } from '../answers/settled-by-hand.ts';
import type { SessionParts } from '../session/session-parts.ts';
import type { RemovalAsked } from '../session/worktree-removal.ts';
import { settingOf } from '../session/setting-of.ts';
import type { SessionRunners } from './session-runners.ts';

interface Due {
  readonly session: string;
  // What made it due. One is tried once for each.
  readonly at: number;
  readonly asked: RemovalAsked;
}

const minute = 60_000;
const betweenErasings = 6 * 60 * minute;

const withWorktree = ({ log }: SessionParts): string[] =>
  log
    .values('session.state')
    .flatMap(({ session, body: { folder, branch } }) =>
      session !== undefined && typeof folder === 'string' && typeof branch === 'string'
        ? [session]
        : [],
    );

// When a session was settled by hand whose pull requests are all merged, at least one.
const settledAt = ({ log, box }: SessionParts, session: string): number | undefined => {
  const [row] = sessionRows(log, session);
  const all = row?.state?.pullRequests ?? [];
  const isMerged = all.length > 0 && all.every(({ state }) => state === 'merged');
  const isHere = row?.owner === box && (row.deleted ?? null) === null;
  return isMerged && isHere ? settledByHand(row) : undefined;
};

const allDue = (parts: SessionParts): Due[] => {
  const { log, now } = parts;
  const all = withWorktree(parts);
  if (all.length === 0) return [];
  const erased = new Set(log.toErase());
  const isOn = settingOf(log, { sort: 'remove-merged-worktrees' });
  return all.flatMap((session): Due[] => {
    if (erased.has(session)) {
      const at = Math.floor(now() / betweenErasings);
      return [{ session, at, asked: { isErased: true } }];
    }
    const at = isOn === true ? settledAt(parts, session) : undefined;
    return at === undefined ? [] : [{ session, at, asked: { isSettled: true } }];
  });
};

// Gives what removes the worktrees that nobody needs any more (4-session-life, 2.3): of sessions that
// were settled by hand with all their pull requests merged, unless the setting says no, and of those
// that were deleted for good. One after the other, as each look reads a whole folder. A worktree that
// has to stay is not tried again until something new makes it due. To be called whenever something may be
// due: it looks once a minute.
export const tidyWorktrees = (
  parts: SessionParts,
  runners: Pick<SessionRunners, 'made'>,
): (() => void) => {
  const tried = new Map<string, number>();
  let isAtIt = false;
  let last = -Infinity;
  const isDue = ({ session, at }: Due): boolean => tried.get(session) !== at;
  const next = async (left: Due[]): Promise<void> => {
    const one = left.shift();
    if (!one) return;
    const runner = runners.made(one.session);
    // While its agent is at work it is only put off.
    const step = runner?.removeWorktree(one.asked);
    if (step) {
      tried.set(one.session, one.at);
      step.after();
      await runner?.removing;
    }
    await next(left);
  };
  return () => {
    const waited = parts.now() - last;
    // Also if the clock was set back.
    if (isAtIt || (waited >= 0 && waited < minute)) return;
    last = parts.now();
    isAtIt = true;
    void (async (): Promise<void> => {
      try {
        await next(allDue(parts).filter((one) => isDue(one)));
      } catch (error) {
        parts.trouble(error);
      }
      isAtIt = false;
    })();
  };
};
