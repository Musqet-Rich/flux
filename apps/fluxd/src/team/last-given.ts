import { fluxItem } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { isOnlyToKnow } from './is-only-to-know.ts';
import { isOwnStop } from './is-own-stop.ts';
import { reportWeight } from './report-weight.ts';
import { timeOf } from './time-of.ts';
import { stoppedBy } from './stopped-by.ts';

const hour = 60 * 60_000;

type Item = ReturnType<LogStore['queue']>[number]['body'];

interface Given {
  readonly at: number;
  // Which of two entries came first, whatever the clocks say.
  readonly stamp: number;
  readonly item: Item;
}

export interface LastGiven {
  // When it was given its wakes, those of the last hour and maybe more. Also when a turn failed before
  // it had read one, or the next would come at once and fail as well.
  readonly wakes: readonly number[];
  // When it was last given something to act on. Nothing if it never was.
  readonly at: number | undefined;
  // Whether that was a wake that only told of members at rest: it names no order,
  // no Lead that gets nothing and no report that was a cause (6-director, 3.3).
  readonly wasRest: boolean;
}

// Not what goes on with its own work, nor what it was told beside something else.
const isNews = (item: Item): boolean =>
  !fluxItem.isOfItsWork(item) &&
  !fluxItem.isOfUpdate(item) &&
  item.what !== 'reports_read' &&
  item.onlyToKnow !== true;

// Whether the operator had stopped it by then, whatever anybody asked of it since.
const wasStopped = (log: LogStore, session: string, stamp: number): boolean => {
  // Read only as far back as `stoppedBy` asks: over a month a Builder gets more than a thousand.
  const older: ReturnType<LogStore['commandsTo']> = {
    *[Symbol.iterator]() {
      for (const one of log.commandsTo(session)) if (one.stamp < stamp) yield one;
    },
  };
  return stoppedBy({ ...log, commandsTo: () => older }, session) === 'operator';
};

const isCause = (log: LogStore, manager: string, id: string, stamp: number): boolean => {
  const report = log.report(id);
  if (!report || !reportWeight.wakes(report.body)) return false;
  return !isOwnStop(log, manager, report) && !wasStopped(log, report.session ?? '', stamp);
};

const isCauseOrder = (log: LogStore, id: string): boolean => {
  const order = log.command(id);
  return order !== undefined && !isOnlyToKnow(order.body);
};

// What is named as "up to and including" came with a handover in front of it, and was no cause (3.1).
const isRest = (log: LogStore, manager: string, { stamp, item }: Given): boolean =>
  item.what === 'wake' &&
  (item.stuck ?? []).length === 0 &&
  !(item.orders ?? []).some(({ id }) => isCauseOrder(log, id)) &&
  !(item.reports ?? []).some(({ id, upTo }) => upTo !== true && isCause(log, manager, id, stamp));

// What this manager was given last. One that came back unread is not `given` any more, so it is none.
export const lastGiven = (log: LogStore, manager: string, now: number): LastGiven => {
  const wakes: number[] = [];
  let last: Given | undefined;
  for (const one of log.newest('queue', manager)) {
    const { body } = one;
    const at = timeOf(log, one);
    if (last && at <= now - hour) break;
    const isWake = fluxItem.isWake(body);
    if (isWake && body.status === 'removed' && typeof body.turn === 'string') wakes.push(at);
    if (body.status !== 'given') continue;
    if (isWake) wakes.push(at);
    if (isNews(body)) last ??= { at, stamp: one.stamp, item: body };
  }
  return { wakes, at: last?.at, wasRest: last !== undefined && isRest(log, manager, last) };
};
