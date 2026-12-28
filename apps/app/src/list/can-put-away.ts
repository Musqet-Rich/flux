import type { SessionRow } from '@flux/protocol';

import { mayBeDirector } from './may-be-director.ts';
import type { Judge } from './standing.ts';

// Whether the operator can settle or snooze it. The Director stays where it is, and those with a
// manager are for the manager to put away.
export const canPutAway = (
  row: Pick<SessionRow, 'session' | 'reportsTo'>,
  judge: Pick<Judge, 'director' | 'leads'>,
): boolean => typeof row.reportsTo !== 'string' && !mayBeDirector(row, judge);
