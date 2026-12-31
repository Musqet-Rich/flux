import type { Draft } from '../log/log-store.ts';
import type { SessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import { team } from '../team/team.ts';
import { managers } from './managers.ts';

// Also one that was until its next message: its agent has the card of a manager, and may be at work
// with it.
const isManager = (log: SessionParts['log'], session: SessionLog): boolean =>
  managers.has(team.roleNow(log, session.session)) || managers.has(session.state()?.card?.role);

// What the log is to have of the notes of this session, if its file says something else by now. A file
// that is gone changes nothing: what was in it is what is left. `hadRole`: it was a manager until now.
export const newNotes = (
  { log, notes }: Pick<SessionParts, 'log' | 'notes'>,
  session: SessionLog,
  hadRole = false,
): Draft[] => {
  if (!session.isOurs() || session.isDeleted()) return [];
  if (!hadRole && !isManager(log, session)) return [];
  const text = notes.read(session.session);
  // Nobody has written anything yet.
  const before = log.values('notes', session.session)[0]?.body.text ?? '';
  return text === undefined || text === before ? [] : [session.entry('notes', { text })];
};
