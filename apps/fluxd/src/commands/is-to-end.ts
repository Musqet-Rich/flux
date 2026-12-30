import type { SessionParts } from '../session/session-parts.ts';
import { sessionLog } from '../session/session-log.ts';
import type { SessionRunner } from '../session/session-runner.ts';
import { team } from '../team/team.ts';

// Whether the agent of a session is to end because the session was settled by hand (4-session-life, 2.3).
// Not while a turn runs or anything is to go on by itself. What is held does not, nor a message for which
// the context has no room: they wait for a person, and are still there for the next agent. To be asked at
// each look, so what costs least comes first.
export const isToEnd = (
  parts: SessionParts,
  session: string,
  runner: Pick<SessionRunner, 'hasAgent' | 'isResting'>,
): boolean => {
  if (!runner.hasAgent || !runner.isResting()) return false;
  const { log } = parts;
  const isMarked = log
    .values('session.mark', session)
    .some(({ body }) => body.name === 'place' && body.value?.place === 'settled');
  if (!isMarked) return false;
  const its = sessionLog(parts, session);
  const { doing, run, why } = its.state() ?? {};
  if (!its.isOurs() || (its.waiting().length > 0 && why !== 'context_full')) return false;
  if (doing !== 'none' || run === 'waiting_for_account') return false;
  const row = team.row(log, session);
  // The Director cannot be settled, whatever was marked before it became that.
  return row !== undefined && !team.isOpen(row) && team.director(log)?.session !== session;
};
