import type { LogStore } from '../log/log-store.ts';
import { whoStopped } from './who-stopped.ts';

// Who stopped a session, if nobody has had it go on since: the operator, or the id of a session.
export const stoppedBy = (log: LogStore, session: string): string | undefined => {
  const last = whoStopped(log, session);
  return last?.did === 'stopped' ? last.by : undefined;
};
