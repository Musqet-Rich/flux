import type { CommandArgs } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import type { SessionLog } from '../session/session-log.ts';
import { turnEntries } from '../session/turn-entries.ts';

// A message from the operator joins the queue. That also lets go of what was held
// (4-session-life, 3.4).
export const messageEntries = (
  log: SessionLog,
  id: string,
  { message, mode }: CommandArgs['session.send'],
): Draft[] => [
  ...turnEntries.letGo(log),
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
