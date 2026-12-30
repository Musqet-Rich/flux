import type { LogStore } from '../log/log-store.ts';
import { compactPoint } from './compact-point.ts';
import type { SessionLog } from './session-log.ts';
import { settingOf } from './setting-of.ts';

// The size at which the agent of a session is to compact by itself inside a turn, or nothing if no
// setting says so.
export const compactAtOf = (log: LogStore, session: SessionLog): number | undefined => {
  const setting = settingOf(log, { sort: 'compact-at' });
  return setting === null ? undefined : compactPoint.wanted(session.state(), setting);
};
