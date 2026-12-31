import type { SessionRow } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { calledTo } from './called-to.ts';
import type { Patience } from './patience.ts';
import { stateWords } from './state-words.ts';
import { stoppedBy } from './stopped-by.ts';
import { team } from './team.ts';
import type { StuckLead } from './wake-facts.ts';
import { waitingFor } from './waiting-for.ts';
import { wasToldOf } from './was-told-of.ts';

const howOf = (row: SessionRow, by: string | undefined): string => {
  if (by === undefined)
    return row.state?.run === 'working' ? 'in a turn for hours' : stateWords(row);
  return by === 'operator' ? 'stopped by the operator' : 'stopped by its manager';
};

// The Leads that get nothing of what waits for them, and of which the Director was not told since they
// last got something (6-director, 3.7). None for anybody else.
export const stuckLeads = (
  log: LogStore,
  manager: SessionRow,
  patience: Pick<Patience, 'stuckSince'>,
): StuckLead[] => {
  if (team.roleOf(log, manager) !== 'director') return [];
  return team.openUnder(log, 'director').flatMap((row) => {
    const { session } = row;
    const since = patience.stuckSince(session, () => waitingFor.now(log, row));
    if (since === undefined) return [];
    if (wasToldOf(log, manager.session, session)) return [];
    const by = stoppedBy(log, session);
    const waiting = waitingFor.causes(log, session);
    return [
      { of: calledTo(log, row), since, how: howOf(row, by), waiting, wakes: by !== 'operator' },
    ];
  });
};
