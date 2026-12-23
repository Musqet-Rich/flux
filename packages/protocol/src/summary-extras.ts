import type { AttentionSummary } from './attention-summary.ts';
import type { RateWindow } from './event-payloads.ts';
import { eventPayloads } from './event-payloads.ts';
import { guards } from './guards.ts';

// The optional fields `SessionSummary` (rpc-methods.ts) takes from beside it, kept out of that
// file for its size and dependency budgets: the tree rows' data (attention-summary.ts) and the
// session's Claude account with that account's usage, defined here (protocol.md § 7) with the
// guards the summary's and the `session.account` frame's checks share.

// `kind` is `oauth` (a claude.ai login, with its email and any org) or `api_key` (a key or bearer
// token in the agent's environment, which names no account). A loose string, so a later kind never
// fails a cached guard.
export interface SessionAccount {
  kind: string;
  email?: string;
  org?: string;
}

export interface SummaryExtras extends AttentionSummary {
  // The account the session's agent runs on, read from the agent's own config at each Claude
  // spawn and with each `rate_limit` reading, so a `/login` switch shows. Absent for pi and
  // opencode, until a Claude spawn or reading since this shipped, when the login cannot be read,
  // and from older daemons.
  account?: SessionAccount;
  // The windows of the newest `rate_limit` reading from any session on the same account (usage
  // limits are the account's), or from this session alone while it has no named account. Sent as
  // last read: a window past its `resetsAt` is stale. Absent until a reading.
  usage?: RateWindow[];
  // The session's Agent is a manager (ADR 0025), resolved at create; with no `chain` it is a
  // plain 0025 manager, whose tree row offers "Make a Lead under…" (ADR 0042 § 17). Absent
  // (never false) otherwise, and from older daemons.
  manager?: boolean;
  // The session's tier (ADR 0063 § 1): a `SessionRole` today, loose so a later value never fails
  // a cached guard. Absent for a plain 0025 manager, which is outside the tiers, and from older
  // daemons. Not `role`, which the box keeps for an Agent's role prompt (ADR 0023 § 2).
  tier?: string;
  // The manager this session was under when that manager's archive left it no room and sent it
  // to Unassigned (ADR 0042 § 15), for the row's "was under X" hint; cleared once it has a parent
  // again. Absent otherwise, and from older daemons.
  wasUnder?: string;
  // The number of the PR the session subscribed to last (ADR 0063 § 7; a pending background
  // `flux_pr_wait` before it, ADR 0058 § 6), for the `waiting_on_pr` chip's "waiting on PR #<n>".
  // Sent with the other tree row data (attention-summary.ts), so absent while the chain gate is
  // closed, when the session is subscribed to no PR, and from older daemons.
  prWait?: number;
}

const { isRecord, isString, isBoolean, isInteger, isOptional } = guards;

const isAccount = (v: unknown): v is SessionAccount =>
  isRecord(v) &&
  isString(v['kind']) &&
  isOptional(v['email'], isString) &&
  isOptional(v['org'], isString);

// Checked as a `rate_limit` event's windows are, so the two never drift.
const isUsage = (v: unknown): v is RateWindow[] => eventPayloads.rate_limit({ windows: v });

// Every field optional, each of its type when present.
const isExtras = (v: Record<string, unknown>): boolean =>
  isOptional(v['account'], isAccount) &&
  isOptional(v['usage'], isUsage) &&
  isOptional(v['manager'], isBoolean) &&
  isOptional(v['tier'], isString) &&
  isOptional(v['wasUnder'], isString) &&
  isOptional(v['prWait'], (n): n is number => isInteger(n, 1));

export const summaryExtras: {
  isAccount: typeof isAccount;
  isUsage: typeof isUsage;
  isExtras: typeof isExtras;
} = { isAccount, isUsage, isExtras };
