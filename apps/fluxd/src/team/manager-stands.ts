import type { SessionRow } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import type { SessionParts } from '../session/session-parts.ts';
import { turnsBefore } from '../session/turns-before.ts';
import type { Stands } from './may-wake.ts';
import type { Patience } from './patience.ts';
import { team } from './team.ts';
import { stoppedBy } from './stopped-by.ts';

export interface Known {
  readonly log: LogStore;
  // Which files are here whole.
  readonly attachments: Pick<SessionParts['attachments'], 'path'>;
  readonly patience: Pick<Patience, 'stuckSince'>;
}

// Whether something in its queue goes before a wake. A message whose files are not all here does not: they
// may never come, and nobody else's news waits for them (6-director, 3.3).
const hasQueue = (
  { log, attachments }: Pick<Known, 'log' | 'attachments'>,
  session: string,
): boolean =>
  log
    .queue(session)
    .filter(({ body }) => body.onlyToKnow !== true)
    .some(({ body: { message } }) =>
      (message?.attachments ?? []).every((one) => attachments.path(one) !== undefined),
    );

// How a manager stands, for `mayWake`.
export const managerStands = (known: Known, row: SessionRow): Stands => {
  const { log } = known;
  const { session, state } = row;
  const role = team.roleOf(log, row);
  // The Director cannot be settled, whatever was marked before it became that.
  const isDirector = team.director(log)?.session === session;
  return {
    leads: isDirector || (role === 'lead' && team.isOpen(row)),
    state: state ?? undefined,
    hasQueue: hasQueue(known, session),
    isStopped: stoppedBy(log, session) !== undefined,
    keepsFailing: state?.why === 'failed' && turnsBefore.keepsFailing(log, session),
  };
};
