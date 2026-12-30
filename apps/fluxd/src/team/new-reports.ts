import type { LogStore } from '../log/log-store.ts';
import type { ReportEntry } from './reports-of.ts';
import { reportsWaiting } from './reports-waiting.ts';

// By the session that wrote them, the oldest first. Only of sessions that report to this manager.
export type NewReports = ReadonlyMap<string, readonly ReportEntry[]>;

// The reports that a manager does not know yet. `read`: those that it has read in the turn that runs. The
// log names them only once that has ended, so until then they still wait there (6-director, 2).
export const newReports = (
  log: LogStore,
  manager: string,
  read: ReadonlySet<string>,
): NewReports => {
  const all = [...reportsWaiting(log, manager).all()].filter(({ body }) => !read.has(body.id));
  return Map.groupBy(all, ({ session }) => session ?? '');
};
