import type { SessionState } from '@flux/protocol';

import { sessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';

const minute = 60_000;
// What an agent left running counts for so long after its last turn (ADR 0048). A server that it started for
// a look may run for days.
const stillCounts = 30 * minute;

const isAtWork = ({ doing, background, turn }: SessionState, now: number): boolean => {
  // A worktree that is cut off is made anew by the next fluxd, and those that are asked for meanwhile are not
  // begun.
  if (doing !== 'none' && doing !== 'worktree') return true;
  const work = background ?? [];
  if (work.length === 0) return false;
  const last = Math.max(turn?.ended ?? 0, ...work.map(({ since }) => since ?? 0));
  return now - last < stillCounts;
};

// The sessions of this box that an update waits for: those in a turn or in a step between two that is lost if it is cut, and those whose
// agent has left something running not long ago. Not one whose agent is not on this box, as nothing of it
// runs here.
export const whatRuns = (parts: Pick<SessionParts, 'box' | 'log' | 'now' | 'agents'>): string[] =>
  parts.log.values('session.state').flatMap(({ session, body }) => {
    if (session === undefined || !isAtWork(body, parts.now())) return [];
    const log = sessionLog(parts, session);
    const agent = parts.agents.get(log.created()?.agent ?? '');
    return log.isOurs() && agent !== undefined ? [session] : [];
  });
