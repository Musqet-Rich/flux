import type { AttentionSummary } from './attention-summary.ts';
import type { RateWindow } from './event-payloads.ts';

// The optional fields `SessionSummary` (rpc-methods.ts) takes from beside it, kept out of that
// file for its size and dependency budgets: the tree rows' data (attention-summary.ts) and the
// session's Claude account with that account's usage, defined here (protocol.md § 7).

// `kind` is `oauth` (a claude.ai login, with its email and any org) or `api_key` (a key or bearer
// token in the agent's environment, which names no account). A loose string, so a later kind never
// fails a cached guard.
export interface SessionAccount {
  kind: string;
  email?: string;
  org?: string;
}

export interface SummaryExtras extends AttentionSummary {
  // The account the session last spawned on, read from the agent's own config at each Claude
  // spawn, so a `/login` switch shows from the next one. Absent for pi and opencode, before a
  // Claude spawn since this shipped, when the login cannot be read, and from older daemons.
  account?: SessionAccount;
  // The newest reading of each `rate_limit` window from any session on the same account (usage
  // limits are the account's), or from this session alone while it has no named account. Sent as
  // last read: a window past its `resetsAt` is stale. Absent until a reading.
  usage?: RateWindow[];
}
