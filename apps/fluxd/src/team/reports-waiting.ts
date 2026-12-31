import type { LogStore } from '../log/log-store.ts';
import type { ReportsNotGiven } from '../log/manager-reads.ts';
import { directorsBefore } from './directors-before.ts';
import { reportsUnder } from './reports-under.ts';
import { team } from './team.ts';

// The reports to this manager that nobody was given yet in its place (6-director, 2). What a former
// Director was given is not new to the next one: that gets it once, with all else that it has to know
// (`handover`), or each change of the Director would wake it for all that ever was.
export const reportsWaiting = (log: LogStore, manager: string): ReportsNotGiven => {
  const isDirector = team.roleNow(log, manager) === 'director';
  const before = isDirector ? directorsBefore(log, manager).sessions : [];
  return log.reportsNotGiven(manager, reportsUnder(log, manager), before);
};
