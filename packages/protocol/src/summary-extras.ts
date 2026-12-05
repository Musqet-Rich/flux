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
  // The newest reading of each `rate_limit` window from any session on the same account (usage
  // limits are the account's), or from this session alone while it has no named account. Sent as
  // last read: a window past its `resetsAt` is stale. Absent until a reading.
  usage?: RateWindow[];
}

const { isRecord, isString, isOptional } = guards;

const isAccount = (v: unknown): v is SessionAccount =>
  isRecord(v) &&
  isString(v['kind']) &&
  isOptional(v['email'], isString) &&
  isOptional(v['org'], isString);

// Checked as a `rate_limit` event's windows are, so the two never drift.
const isUsage = (v: unknown): v is RateWindow[] => eventPayloads.rate_limit({ windows: v });

// Both fields optional, each of its type when present.
const isExtras = (v: Record<string, unknown>): boolean =>
  isOptional(v['account'], isAccount) && isOptional(v['usage'], isUsage);

export const summaryExtras: {
  isAccount: typeof isAccount;
  isUsage: typeof isUsage;
  isExtras: typeof isExtras;
} = { isAccount, isUsage, isExtras };
