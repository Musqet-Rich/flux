import type { LogStore } from '../log/log-store.ts';
import { reportsUnder } from './reports-under.ts';
import { reportsWaiting } from './reports-waiting.ts';

// The ids of the reports that a former Director was given and this one was not. They wake nobody and are
// not told of as new, but this one gets them once, with its handover (6-director, 3.1). None for a Lead.
export const oldReports = (log: LogStore, manager: string): ReadonlySet<string> => {
  const all = log.reportsNotGiven(manager, reportsUnder(log, manager));
  const waiting = reportsWaiting(log, manager);
  // Most often there are none, and then none is read.
  if (all.count === waiting.count) return new Set();
  const isNew = new Set([...waiting.all()].map(({ body }) => body.id));
  return new Set([...all.all()].map(({ body }) => body.id).filter((id) => !isNew.has(id)));
};
