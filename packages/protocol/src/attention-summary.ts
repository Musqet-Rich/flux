// What the manager tree's rows show (ADR 0042 § 17), kept beside rpc-methods.ts, whose
// `SessionSummary` extends it. Each is absent from a daemon before this shipped, and from one whose
// chain gate is closed. The box computes all three, so a device never re-derives routing.

export interface AttentionSummary {
  // The one state chip, by precedence: `needs_you`, `down`, `crashed`, `paused`, `held`,
  // `with_manager`, `running`, `waiting_on_pr` (subscribed to a PR, ADR 0063 § 7), `idle`.
  // A loose string, so a later value never fails a cached guard.
  attention?: string;
  // The row's line: the `status:` of the session's last parseable report (§ 6) or, with no
  // parent, the start of its latest reply.
  lastStatus?: string;
  // The seq of its newest unread-eligible event: not an audit row (`routed`, `escalated`,
  // `manager.acted`, `manager.answered`, `wake`, `turn.started`) nor inside a wake-only turn.
  unreadSeq?: number;
}
