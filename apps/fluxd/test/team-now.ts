import type { LogStore } from '../src/log/log-store.ts';
import { team } from '../src/team/team.ts';
import type { TrialTeam } from './trial-team.ts';

// Of each manager that there is now its members: the Leads, and before them the Director, if there is one.
export const teamNow = (
  log: LogStore,
  { members }: Pick<TrialTeam, 'members'>,
): ReadonlyMap<string, readonly string[]> => {
  const director = team.director(log)?.session;
  const own = director === undefined ? [] : [[director, [...members.keys()]] as const];
  return new Map([...own, ...members]);
};
