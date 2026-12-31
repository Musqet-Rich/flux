import type { SessionParts } from '../session/session-parts.ts';
import { team } from '../team/team.ts';
import { managers } from './managers.ts';

// Before each turn of a manager: its card tells it to read them, so there is something to read.
export const beginNotes = (
  { log, notes }: Pick<SessionParts, 'log' | 'notes'>,
  session: string,
): void => {
  if (managers.has(team.roleNow(log, session))) notes.begin(session);
};
