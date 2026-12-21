// The report gate's verdict (ADR 0063 § 4.1), pure: a managed turn may end once it has reported.
// Any kind passes, `progress` included, and nothing in the report's text is read: what a report
// wakes is routing's call, never the gate's. Until flux_notify is removed (ADR 0063 build slice
// 9) a notify counts as a report too, since a managed agent's instructions and the flux_report
// description still end its turn with one, and a session moved under a manager keeps the tools it
// spawned with. The hook blocks once only (Claude's `stop_hook_active`), so the message is said at
// most once a turn.

export interface GateFacts {
  // How many `report` and `notify` events the turn logged.
  reports: number;
}

export interface GateVerdict {
  // Absent when the turn may end; otherwise what the agent is told.
  block?: string;
}

const message =
  'Before you stop: call flux_report with what this turn did (any kind; progress if you are still working), then end your turn.';

export const gateVerdict = (f: GateFacts): GateVerdict => (f.reports > 0 ? {} : { block: message });
