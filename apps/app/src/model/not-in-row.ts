import type { CommandArgs, SessionRow } from '@flux/protocol';

import type { Taken } from './last-chosen.ts';

// The model and effort that a box has taken for a session and that are not in this row of it yet.
export const notInRow = (
  all: ReadonlyMap<string, Taken>,
  row: SessionRow,
): CommandArgs['session.model'] => {
  const last = all.get(row.session);
  return last?.row === row ? last.choice : {};
};
