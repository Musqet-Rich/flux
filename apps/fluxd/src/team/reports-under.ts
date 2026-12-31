import type { LogStore } from '../log/log-store.ts';
import { team } from './team.ts';

// The sessions that report to this one, also those that are settled. None if it leads nobody.
export const reportsUnder = (log: LogStore, manager: string): string[] => {
  const role = team.roleNow(log, manager);
  if (role !== 'director' && role !== 'lead') return [];
  const name = role === 'director' ? 'director' : manager;
  const isDeleted = new Set(
    log
      .values('session.deleted')
      .filter(({ body }) => body.deleted)
      .map(({ session }) => session),
  );
  return log
    .values('session.created')
    .filter(({ body, session }) => body.reportsTo === name && !isDeleted.has(session))
    .flatMap(({ session }) => session ?? []);
};
