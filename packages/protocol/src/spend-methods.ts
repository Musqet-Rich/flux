import type { RateWindow, TokenUsage } from './event-payloads.ts';
import { eventPayloads } from './event-payloads.ts';
import { guards } from './guards.ts';
import type { SessionAccount } from './summary-extras.ts';
import { summaryExtras } from './summary-extras.ts';

// The Spend page's calls (ADR 0063 § 11, protocol.md § 7), merged into `RpcMethods`. They only
// show: nothing on the box reads the stop line but `spend.read`, and no spend figure pauses,
// refuses or slows a session.

// A usage window of an account as last read, with the projection to its reset at the rate seen
// between the first reading since the window began and the newest: `utilisation` plus that rate
// times the time left. A fraction like `utilisation`, and past 1 when the rate would run out before
// the reset. Absent until two readings at different times exist in the window, once the reset has
// passed (the reading is then stale), and when the rate is falling.
export interface SpendWindow extends RateWindow {
  // When the newest reading was taken (the `rate_limit` event's `ts`); absent for a reading filed
  // before this shipped.
  readAt?: string;
  projected?: number;
}

// One row per account the box has seen readings for: `key` names it to `spend.setStopLine`, and
// either `account` is the login or `session` is the live session keeping its own readings (one
// with no named account, such as an API key). `stopLine` is the operator's marker for the weekly window, a fraction of it; absent
// when unset, which draws no marker.
export interface SpendAccount {
  key: string;
  account?: SessionAccount;
  session?: string;
  windows: SpendWindow[];
  stopLine?: number;
}

// A session's tokens from its `turn.ended` usage: `today` since the box's local midnight, `week`
// since local midnight six days before, so the seven calendar days ending today.
export interface SessionSpend {
  session: string;
  title: string;
  // `SessionSummary.tier`, loose for the same reason; absent outside the tiers.
  tier?: string;
  archived?: boolean;
  // Deleted (`SessionSummary.deleted`): listed for the tokens it spent this week, which still count.
  deleted?: boolean;
  today: TokenUsage;
  week: TokenUsage;
}

// A Lead (or the Director) with the sessions under it, its own tokens in `head`.
export interface SpendGroup {
  head: SessionSpend;
  sessions: SessionSpend[];
}

// What `spend.read` answers. Every list is biggest first by the sum of the four `week` counts, and
// `leads` by the group's sum (head and sessions). `director` is the Director with any session
// placed straight under it; `unmanaged` holds the sessions under no Lead or Director. A session is
// listed while it is live or has tokens in the week. `today` and `week` give the local midnights
// the counts start at, as ISO instants.
export interface Spend {
  accounts: SpendAccount[];
  director?: SpendGroup;
  leads: SpendGroup[];
  unmanaged: SessionSpend[];
  since: { today: string; week: string };
}

export interface SpendMethods {
  'spend.read': { params: Record<string, never>; result: Spend };
  // Sets the account's stop line, a fraction in (0, 1], or clears it with `null`. `not_found` for
  // a key `spend.read` does not list.
  'spend.setStopLine': {
    params: { key: string; stopLine: number | null };
    result: Record<string, never>;
  };
}

const { isRecord, isString, isNumber, isBoolean, isInteger, isArrayOf, isOptional } = guards;

const isEmpty = (v: unknown): v is Record<string, never> =>
  isRecord(v) && Object.keys(v).length === 0;

const isFraction = (v: unknown): v is number => isNumber(v) && v > 0 && v <= 1;

type Params = { [M in keyof SpendMethods]: (v: unknown) => v is SpendMethods[M]['params'] };

const params: Params = {
  'spend.read': isEmpty,
  'spend.setStopLine': (v): v is SpendMethods['spend.setStopLine']['params'] =>
    isRecord(v) &&
    isString(v['key']) &&
    v['key'].length > 0 &&
    (v['stopLine'] === null || isFraction(v['stopLine'])),
};

const isTokens = (v: unknown): v is TokenUsage =>
  isRecord(v) &&
  isInteger(v['input'], 0) &&
  isInteger(v['output'], 0) &&
  isInteger(v['cacheRead'], 0) &&
  isInteger(v['cacheWrite'], 0);

const isWindow = (v: unknown): v is SpendWindow =>
  isRecord(v) &&
  eventPayloads.rate_limit({ windows: [v] }) &&
  isOptional(v['readAt'], isString) &&
  isOptional(v['projected'], (n): n is number => isNumber(n) && n >= 0);

const isAccountRow = (v: unknown): v is SpendAccount =>
  isRecord(v) &&
  isString(v['key']) &&
  isOptional(v['account'], summaryExtras.isAccount) &&
  isOptional(v['session'], isString) &&
  isArrayOf(v['windows'], isWindow) &&
  isOptional(v['stopLine'], isFraction);

const isSessionSpend = (v: unknown): v is SessionSpend =>
  isRecord(v) &&
  isString(v['session']) &&
  isString(v['title']) &&
  isOptional(v['tier'], isString) &&
  isOptional(v['archived'], isBoolean) &&
  isOptional(v['deleted'], isBoolean) &&
  isTokens(v['today']) &&
  isTokens(v['week']);

const isGroup = (v: unknown): v is SpendGroup =>
  isRecord(v) && isSessionSpend(v['head']) && isArrayOf(v['sessions'], isSessionSpend);

const isSpend = (v: unknown): v is Spend =>
  isRecord(v) &&
  isArrayOf(v['accounts'], isAccountRow) &&
  isOptional(v['director'], isGroup) &&
  isArrayOf(v['leads'], isGroup) &&
  isArrayOf(v['unmanaged'], isSessionSpend) &&
  isRecord(v['since']) &&
  isString(v['since']['today']) &&
  isString(v['since']['week']);

type Results = { [M in keyof SpendMethods]: (v: unknown) => v is SpendMethods[M]['result'] };

// Results' guards, spread into rpc-results.ts's.
const results: Results = {
  'spend.read': isSpend,
  'spend.setStopLine': isEmpty,
};

// The sum of a usage's four counts, the order every list is in.
const total = (u: TokenUsage): number => u.input + u.output + u.cacheRead + u.cacheWrite;

export const spendMethods: { params: Params; results: Results; total: typeof total } = {
  params,
  results,
  total,
};
