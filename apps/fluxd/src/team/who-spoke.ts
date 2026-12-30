import type { Reader } from './reader.ts';
import { shownTitle } from './shown-title.ts';
import { team } from './team.ts';

const prefix = 'session:';

// Who wrote a message to a session, for the manager that reads it.
export const whoSpoke = ({ log, manager }: Reader, from: string): string => {
  if (from === 'operator') return 'The operator';
  if (!from.startsWith(prefix)) return 'Flux';
  const session = from.slice(prefix.length);
  if (session === manager.session) return 'You';
  const row = team.row(log, session);
  if (!row) return 'Another session';
  return team.roleOf(log, row) === 'director' ? 'The Director' : `The session ${shownTitle(row)}`;
};
