import type { FluxItem } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import type { SessionLog } from './session-log.ts';

// That the agent has read these reports itself, for the write that ends its turn as finished: a turn
// that ended in another way may not have come to act on them (6-director, 2). An item without a text, and
// never anything but given. One that a wake named meanwhile is not named again.
export const reportsRead = (log: SessionLog, turn: string, read: ReadonlySet<string>): Draft[] => {
  if (read.size === 0) return [];
  const named = new Set(log.given().flatMap(({ reports }) => (reports ?? []).map(({ id }) => id)));
  const reports = [...read].filter((id) => !named.has(id)).map((id) => ({ id }));
  if (reports.length === 0) return [];
  return [
    log.entry('queue', {
      // Of the turn, which has one at most.
      id: `${turn.slice(0, 56)}-reports`,
      from: 'flux',
      what: 'reports_read' satisfies FluxItem,
      mode: 'queue',
      status: 'given',
      turn,
      reports,
      message: null,
    }),
  ];
};
