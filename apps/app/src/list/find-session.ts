import type { SessionRow } from '@flux/protocol';

import type { Value } from '../connection/value-list.ts';
import { valuesNow } from '../page/values-now.ts';
import { canPutAway } from './can-put-away.ts';
import { describeSession } from './describe-session.ts';
import type { HeldPlace } from './next-hold.ts';
import { sinceOf } from './since-of.ts';
import type { Judge } from './standing.ts';
import { standing } from './standing.ts';

// The session that is open, and where it belongs in the list.
export interface FoundSession extends HeldPlace {
  row: SessionRow;
  // What its row says below the title.
  line: string;
  // How it stands, as its own screen says it.
  stands: string;
  // Where it is, if the box has a name.
  box: string | undefined;
  canPutAway: boolean;
}

// What a chat has to know of its session, if that is in the list.
export const findSession = (
  session: string | undefined,
  all: readonly SessionRow[],
  values: readonly Value[],
  judge: Judge,
): FoundSession | undefined => {
  const row = all.find((one) => one.session === session);
  if (row === undefined) return undefined;
  const now = standing(row, judge);
  const { line, standing: stands } = describeSession(row, now, judge.now);
  return {
    row,
    standing: now,
    since: sinceOf(row),
    line,
    stands,
    box: valuesNow.boxName(values, row.owner),
    canPutAway: canPutAway(row, judge),
  };
};
