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
  const stands = standing(row, judge);
  return {
    row,
    standing: stands,
    since: sinceOf(row),
    line: describeSession(row, stands, judge.now).line,
    box: valuesNow.boxName(values, row.owner),
    canPutAway: canPutAway(row, judge.leads.has(row.session), judge.director),
  };
};
