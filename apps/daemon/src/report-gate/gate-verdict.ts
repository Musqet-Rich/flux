// The report gate's verdict (ADR 0063 § 4.1), pure: a managed turn may end once it has reported.
// Any kind passes, `progress` included, and nothing in the report's text is read: what a report
// wakes is routing's call, never the gate's. Until flux_notify is removed (ADR 0063 build slice
// 9) a notify counts as a report too, since a managed agent's instructions and the flux_report
// description still end its turn with one. The hook blocks once only (Claude's
// `stop_hook_active`), so the message is said at most once a turn.

export interface GateFacts {
  // How many `report` and `notify` events the turn logged.
  reports: number;
}

export interface GateVerdict {
  // Absent when the turn may end; otherwise what the agent is told.
  block?: string;
}

// Until the wake rules read reports (ADR 0063 build slice 6) the router still wakes on a notify,
// and the flux_report description says so; the message asks for both, so a blocked agent neither
// loses its routed report nor is told the opposite of its tool's text. Slice 9 drops the notify.
const message =
  'Before you stop: report to your manager. Call flux_report (any kind; progress if you are still working) and, until Flux 2.0, flux_notify as your instructions say; then end your turn.';

export const gateVerdict = (f: GateFacts): GateVerdict => (f.reports > 0 ? {} : { block: message });
