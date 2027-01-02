import type { SessionRow } from '@flux/protocol';
import { needsOperator } from '@flux/protocol';

import type { Value } from '../connection/value-list.ts';
import { accountWorry } from '../page/account-worry.ts';
import { valuesNow } from '../page/values-now.ts';
import { describeSession } from './describe-session.ts';
import { mayPlace } from './may-place.ts';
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
  // It is in Needs you, and that is for its manager to see to.
  isForManager: boolean;
}

// As the list has it: one that is settled, or not there, leads nobody (`inbox`).
const hasManager = (
  { reportsTo, session }: SessionRow,
  all: readonly SessionRow[],
  judge: Judge,
): boolean => {
  const boss = reportsTo === 'director' ? judge.director : reportsTo;
  return all.some(
    (one) => one.session === boss && one.session !== session && standing(one, judge) !== 'settled',
  );
};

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
  const isForManager = now === 'needs_you' && !needsOperator(row, hasManager(row, all, judge));
  const account = now === 'waiting' ? accountWorry(values, row.owner, judge.now) : undefined;
  const { line, standing: stands } = describeSession(
    row,
    now,
    judge.now,
    isForManager,
    account?.short,
  );
  return {
    row,
    standing: now,
    since: sinceOf(row),
    line,
    stands,
    box: valuesNow.boxName(values, row.owner),
    canPutAway: mayPlace.canPutAway(row, judge),
    isForManager,
  };
};
