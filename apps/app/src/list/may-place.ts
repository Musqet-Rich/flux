import type { SessionRow } from '@flux/protocol';

import { mayBeDirector } from './may-be-director.ts';
import type { Judge } from './standing.ts';

type Row = Pick<SessionRow, 'session' | 'reportsTo'>;
type Team = Pick<Judge, 'director' | 'leads'>;

// Whether the operator can settle, snooze or delete it. The Director stays where it is.
const canPutAway = (row: Row, judge: Team): boolean => !mayBeDirector(row, judge);

// Whether it can go elsewhere among those of its part of the list. One in a team has its place there.
const canMove = (row: Row, judge: Team): boolean =>
  typeof row.reportsTo !== 'string' && canPutAway(row, judge);

export const mayPlace = { canPutAway, canMove } as const;
