import type { FluxItem } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import type { ToldInTurn } from './flux-tool.ts';
import type { SessionLog } from './session-log.ts';

// That the agent has heard of these reports and orders by its own tools, for the write that ends its turn
// as finished: a turn that ended in another way may not have come to act on them (6-director, 2). An item
// without a text, and never anything but given. A report that a wake named meanwhile is not named again.
export const reportsRead = (log: SessionLog, turn: string, told: ToldInTurn): Draft[] => {
  if (told.reports.size + told.orders.size === 0) return [];
  const named = new Set(log.given().flatMap(({ reports }) => (reports ?? []).map(({ id }) => id)));
  const reports = [...told.reports].filter((id) => !named.has(id)).map((id) => ({ id }));
  const orders = [...told.orders].map((id) => ({ id }));
  if (reports.length + orders.length === 0) return [];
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
      ...(orders.length > 0 && { orders }),
      message: null,
    }),
  ];
};
