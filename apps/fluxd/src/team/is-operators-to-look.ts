import type { SessionRow } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { reportsOf } from './reports-of.ts';

// Whether a session failed so often in a row that the operator was asked to look there (6-director, 2).
// Its state says no more than that it failed: the last report that Flux wrote of it says this.
export const isOperatorsToLook = (
  log: Pick<LogStore, 'values' | 'toOurs'>,
  { session, state }: Pick<SessionRow, 'session' | 'state'>,
): boolean => {
  if (state?.run !== 'needs_you' || state.why !== 'failed') return false;
  const last = reportsOf
    .of(log, session, 'all')
    .findLast(({ body }) => typeof body.code === 'string');
  return last?.body.code === 'failed_again';
};
