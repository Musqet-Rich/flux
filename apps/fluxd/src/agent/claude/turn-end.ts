import type { TurnEnd } from '../agent.ts';
import { list } from '../list.ts';
import { record } from '../record.ts';

export interface TurnSoFar {
  // Flux asked for it to stop.
  readonly stopping: boolean;
  // Claude said at its start that it uses another sign-in than was agreed to.
  readonly otherSignIn?: boolean;
  // The `rate_limit_info` that came in this turn and said that the account can do no more.
  readonly limit?: unknown;
}

const text = (value: unknown): value is string => typeof value === 'string' && value !== '';

const reasonOf = (result: Readonly<Record<string, unknown>>): string => {
  const said = [result['result'], ...list(result['errors']), result['subtype']];
  return said.find((one) => text(one)) ?? 'it gave no reason';
};

const whyOf = (
  { api_error_status: status, api_error: kind }: Readonly<Record<string, unknown>>,
  limited: boolean,
): 'limit' | 'signed-out' | 'billing' | 'service' | 'other' => {
  if (limited || kind === 'usage_limit_reached') return 'limit';
  if (status === 401 || status === 403 || kind === 'no_credential') return 'signed-out';
  if (status === 402) return 'billing';
  // 429 without a limit that was reached: too many requests at once.
  const broken = typeof status === 'number' && (status === 429 || status >= 500);
  return broken || kind === 'connection_failed' ? 'service' : 'other';
};

// How a turn ended, from its `result`. Decided by numbers and names only: the text of an error is
// for the person, and changes with any release.
export const turnEnd = (
  result: Readonly<Record<string, unknown>>,
  { stopping, otherSignIn = false, limit }: TurnSoFar,
): TurnEnd => {
  // However it ended, also when it was too late to stop it.
  if (otherSignIn) {
    const reason = 'Claude would have used a different account.';
    return { how: 'failed', why: 'other-sign-in', reason };
  }
  // Claude calls a turn that was stopped an error, or a success if a `Stop` hook had it go on.
  const aborted = String(result['terminal_reason']).startsWith('aborted');
  if (stopping && aborted) return { how: 'stopped' };
  if (result['is_error'] === false) return { how: 'finished' };
  const reason = reasonOf(result);
  const why = whyOf(result, limit !== undefined);
  if (why === 'other') return { how: 'failed', why, reason };
  if (why === 'service') return { how: 'out', why, reason };
  // In seconds.
  const { resetsAt } = record(limit);
  return {
    how: 'out',
    why,
    reason,
    ...(typeof resetsAt === 'number' && { resetsAt: resetsAt * 1000 }),
  };
};
