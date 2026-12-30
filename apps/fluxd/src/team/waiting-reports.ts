import type { LogStore } from '../log/log-store.ts';
import { reportsWaiting } from './reports-waiting.ts';
import { team } from './team.ts';
import type { WaitingReport } from './wake-facts.ts';
import { withWords } from './with-words.ts';

// The reports to this manager that it was not given yet, the oldest first, with what Flux adds to them
// (6-director, 3.3).
export const waitingReports = (log: LogStore, manager: string): WaitingReport[] => {
  const all = [...reportsWaiting(log, manager).all()];
  const bySession = Map.groupBy(all, ({ session = '' }) => session);
  const made = new Map(
    [...bySession].flatMap(([session, theirs]) => {
      const row = team.row(log, session);
      if (!row) return [];
      return withWords(log, manager, row, theirs).map((one, at) => [theirs[at], one] as const);
    }),
  );
  return all.flatMap((one) => made.get(one) ?? []);
};
