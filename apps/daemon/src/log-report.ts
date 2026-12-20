import type { FluxEvent } from '@flux/protocol';

import type { ControlRequest } from './create-control-socket.ts';
import type { EventLog } from './create-event-log.ts';
import type { SessionRecord } from './create-session-store.ts';
import { DaemonError } from './daemon-error.ts';

// The control socket's `report` (flux_report, ADR 0063 § 4): logs one `report` event, with the
// agent's typed fields as given, on the reporting session's own log. Only a session with a parent
// reports (§ 1.5): a top-level one, the Director or a session outside the tree, is refused before
// anything is logged, since its reply is its message to the operator (§ 3.1). Its spawn lists no
// flux_report, so this is reached only by an agent the operator moved out of the tree mid-run.
// What the report wakes is the router's (§ 5); this only logs it.

export interface LogReportOptions {
  log: Pick<EventLog, 'append'>;
  emit: (event: FluxEvent) => void;
}

type ReportRequest = Extract<ControlRequest, { type: 'report' }>;

const topLevelRefusal =
  'flux_report is only for a session with a manager. This session is top-level: put your status and any question in your reply instead.';

export const logReport = (
  options: LogReportOptions,
  record: Pick<SessionRecord, 'session' | 'parent'>,
  request: ReportRequest,
): void => {
  if (record.parent === undefined) throw new DaemonError('bad_params', topLevelRefusal);
  const { kind, status, needs, next } = request;
  const event = options.log.append(record.session, {
    type: 'report',
    payload: { kind, status, needs, next },
  });
  options.emit(event);
};
