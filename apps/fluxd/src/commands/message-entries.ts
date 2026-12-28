import type { CommandArgs } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import type { SessionLog } from '../session/session-log.ts';

// A message from the operator joins the queue. That also lets go of what was held
// (4-session-life, 3.4).
export const messageEntries = (
  log: SessionLog,
  id: string,
  { message, mode }: CommandArgs['session.send'],
): Draft[] => [
  ...log
    .queue()
    .filter(({ status }) => status === 'held')
    .map((item) => log.entry('queue', { ...item, status: 'waiting' })),
  log.entry('queue', {
    id,
    from: 'operator',
    mode,
    status: 'waiting',
    turn: null,
    reports: null,
    message,
  }),
];
