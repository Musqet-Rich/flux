import type { SessionRow } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { team } from '../team/team.ts';

// Who looks after a session. `operator`: it is the Director, or in no team. `manager`: the one that it
// reports to. `nobody`: it is in a team, and nobody is above it that could answer.
export type Whose = 'operator' | 'manager' | 'nobody';

// By its role at this moment (6-director, 3.7).
export const whoseItIs = (log: LogStore, row: SessionRow): Whose => {
  const role = team.roleOf(log, row);
  if (role === 'director' || role === 'ordinary') return 'operator';
  if (team.managerOf(log, row)) return 'manager';
  return team.isOpen(row) ? 'nobody' : 'manager';
};
