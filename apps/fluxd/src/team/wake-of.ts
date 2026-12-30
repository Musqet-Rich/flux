import type { LogStore } from '../log/log-store.ts';
import { failedOrders } from './failed-orders.ts';
import { lastGiven } from './last-given.ts';
import { type Known, managerStands } from './manager-stands.ts';
import { mayWake } from './may-wake.ts';
import { memberRests } from './member-rests.ts';
import { team } from './team.ts';
import { waitingReports } from './waiting-reports.ts';
import { type WakeHolds, type WhichWake, whichWake } from './which-wake.ts';

// Whether this manager is to be woken now, with what, or when to ask again. It is asked often, so what
// does not matter is not read.
const now = (known: Known, manager: string, at: number): WhichWake => {
  const { log } = known;
  const row = team.row(log, manager);
  const stands = row && managerStands(known, row);
  if (!stands || !mayWake(stands)) return { do: 'nothing' };
  const reports = waitingReports(log, manager);
  const orders = failedOrders(log, manager);
  const last = lastGiven(log, manager, at);
  const hasCause = [...reports, ...orders].some(({ wakes }) => wakes);
  // The reason of an earlier halt may still stand there.
  const asks = stands.state?.run === 'needs_you' && stands.state.why === 'question';
  const mayRest = !hasCause && !last.wasRest && !asks;
  const waiting = new Set(reports.map(({ from }) => from.id));
  const resting = mayRest ? memberRests(log, row, waiting) : [];
  const { at: given, wakes } = last;
  return whichWake.now({ stands, reports, orders, resting, lastGiven: given, wakes }, at);
};

// What goes along with an order from above that opens a turn of this manager. Never with a message of the
// operator (6-director, 3.3).
const along = (log: LogStore, manager: string, at: number): WakeHolds | undefined =>
  whichWake.along(
    { reports: waitingReports(log, manager), orders: failedOrders(log, manager) },
    at,
  );

export const wakeOf = { now, along };
