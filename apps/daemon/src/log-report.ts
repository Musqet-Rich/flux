import type { FluxEvent } from '@flux/protocol';

import type { ControlRequest } from './create-control-socket.ts';
import type { EventLog } from './create-event-log.ts';
import type { SessionStore } from './create-session-store.ts';
import { DaemonError } from './daemon-error.ts';
import { hasManager } from './tree/has-manager.ts';

// The control socket's `report` (flux_report, ADR 0063 § 4): logs one `report` event, with the
// agent's typed fields as given, on the reporting session's own log. Only a managed session
// reports (tree/has-manager.ts): a top-level one, the Director, a session outside the tree or one
// whose manager is archived, is refused before anything is logged, since its reply is its message
// to the operator (§ 3.1). Its spawn lists no flux_report, so this is reached only by an agent
// whose place changed while it ran. What the report wakes is the router's (§ 5); this only logs.

export interface LogReportOptions {
  log: Pick<EventLog, 'append'>;
  sessions: Pick<SessionStore, 'get'>;
  emit: (event: FluxEvent) => void;
}

type ReportRequest = Extract<ControlRequest, { type: 'report' }>;

const topLevelRefusal =
  'flux_report is only for a session with a manager. This session has none now (it is top-level, or its manager was archived): put your status and any question in your reply instead.';

export const logReport = (options: LogReportOptions, request: ReportRequest): void => {
  if (!hasManager(options.sessions, request.session)) {
    throw new DaemonError('bad_params', topLevelRefusal);
  }
  const { session, kind, status, needs, next } = request;
  options.emit(
    options.log.append(session, { type: 'report', payload: { kind, status, needs, next } }),
  );
};
