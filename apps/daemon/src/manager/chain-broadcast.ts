import type { ControlRequest } from '../create-control-socket.ts';
import type { SessionRecord } from '../create-session-store.ts';
import { managerBroadcast } from '../manager-broadcast.ts';
import type { ManagerControlOptions } from './manager-types.ts';
import { reportMode } from './report-mode.ts';

// `flux_session_broadcast` with the chain floor's one check ahead of the fan-out (ADR 0042 § 6): a
// plain manager naming `report` is refused once, before any copy is sent, rather than once per
// target. Each copy is then a whole `session.send` (manager-broadcast.ts), carrying `report`.
export const chainBroadcast = (
  options: ManagerControlOptions,
  caller: SessionRecord,
  request: Extract<ControlRequest, { type: 'session.broadcast' }>,
  send: (request: Extract<ControlRequest, { type: 'session.send' }>) => Promise<unknown>,
): Promise<unknown> => {
  reportMode.refusePlain(reportMode.chainCaller(options, caller), 'report', request.report);
  return managerBroadcast.fan(options.sessions, request, send);
};
