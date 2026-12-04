import type { ControlRequest } from '../create-control-socket.ts';
import type { SessionRecord } from '../create-session-store.ts';
import { managerEvents } from '../manager-events.ts';
import { chainScope } from './chain-scope.ts';
import type { ManagerControlOptions } from './manager-types.ts';

// `flux_events_read` within a `chain` manager's reach (ADR 0042 § 2): a read, so a general sees
// only its subtree and the field marshal sees everything. A target outside it is refused; an
// untargeted read by a general covers only its descendants. Plain managers read as before.
export const chainEvents = (
  options: ManagerControlOptions,
  caller: SessionRecord,
  request: Extract<ControlRequest, { type: 'events.read' }>,
): { text: string; count: number } => {
  if (request.target !== undefined) {
    const target = options.sessions.get(request.target);
    chainScope.refuse(options.sessions, caller, target, 'events.read');
    return managerEvents.read(options, request);
  }
  return managerEvents.read(options, request, chainScope.readable(options.sessions, caller));
};
