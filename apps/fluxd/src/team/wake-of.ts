import { failedOrders } from './failed-orders.ts';
import { lastGiven } from './last-given.ts';
import { type Known, managerStands } from './manager-stands.ts';
import { mayWake } from './may-wake.ts';
import { oneLook } from './one-look.ts';
import { restsToTell } from './rests-to-tell.ts';
import { stuckLeads } from './stuck-leads.ts';
import { team } from './team.ts';
import { waitingReports } from './waiting-reports.ts';
import { type WakeHolds, type WhichWake, whichWake } from './which-wake.ts';

// Whether this manager is to be woken now, with what, or when to ask again. It is asked often, so what
// does not matter is not read.
const now = (asked: Known, manager: string, at: number): WhichWake => {
  const log = oneLook(asked.log);
  const known = { ...asked, log };
  const row = team.row(log, manager);
  const stands = row && managerStands(known, row);
  if (!stands || !mayWake(stands)) return { do: 'nothing' };
  const reports = waitingReports(log, manager);
  const orders = failedOrders(log, manager);
  const stuck = stuckLeads(log, row, known.patience);
  const last = lastGiven(log, manager, at);
  const hasCause = [...reports, ...orders, ...stuck].some(({ wakes }) => wakes);
  // The reason of an earlier halt may still stand there.
  const asks = stands.state?.run === 'needs_you' && stands.state.why === 'question';
  const mayRest = !hasCause && !last.wasRest && !asks;
  const waiting = new Set(reports.map(({ from }) => from.id));
  const resting = mayRest ? restsToTell(log, row, waiting) : [];
  const { at: given, wakes } = last;
  return whichWake.now({ stands, reports, orders, stuck, resting, lastGiven: given, wakes }, at);
};

// What goes along with an order from above that opens a turn of this manager. Never with a message of the
// operator (6-director, 3.3).
const along = (
  { log: whole, patience }: Pick<Known, 'log' | 'patience'>,
  manager: string,
  at: number,
): WakeHolds | undefined => {
  const log = oneLook(whole);
  const row = team.row(log, manager);
  const [reports, orders] = [waitingReports(log, manager), failedOrders(log, manager)];
  return whichWake.along({ reports, orders, stuck: row ? stuckLeads(log, row, patience) : [] }, at);
};

export const wakeOf = { now, along };
