import { controlLost } from './control-lost.ts';
import { DaemonError } from './daemon-error.ts';
import type { Control } from './mcp-control.ts';

// A wait carried across a daemon restart: flux_pr_wait and flux_session_wait (and flux_pr_status,
// which may wait for a first poll) change nothing, so when the daemon drops the call they
// reconnect and ask again with what is left of the original timeout. While the daemon is down
// they back off, from a quarter second doubling to five, and give up when that time runs out,
// answering `null` so the tool can say the wait was interrupted. Only a call that reached the
// daemon is carried on: one that never could (no daemon at all) fails as before. A cancelled call
// never reconnects, and a cancel during the backoff ends it at once.

export interface Asked {
  // The original timeout's budget left, a whole number of milliseconds of at least 1.
  timeoutMs: number;
  // When the first call began (epoch ms), for a wait whose condition counts from its start.
  since: number;
}

export interface WaitClock {
  now: () => number;
  // Resolves after `ms`, or at once when `signal` aborts.
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
}

const firstBackoffMs = 250;
const maxBackoffMs = 5000;

const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });

// Real time; a test replaces its members (vi.spyOn) to run the backoff on a fake clock.
const clock: WaitClock = { now: () => Date.now(), sleep };

const cancelled = (): DaemonError => new DaemonError('internal', 'cancelled');

// A function, not an inline test, so a check after an await is not narrowed by one before it.
const isAborted = (signal?: AbortSignal): boolean => signal?.aborted === true;

// `first` is the call as the tool made it; `again` builds each re-issue from the time left.
interface Calls {
  first: Record<string, unknown>;
  again: (asked: Asked) => Record<string, unknown>;
}

interface Run {
  control: Control;
  calls: Calls;
  since: number;
  deadline: number;
  signal: AbortSignal | undefined;
}

// One call, then, when the daemon dropped it, a backoff and the next: a chain, not a loop, so
// each attempt ends on its own await. `backoff` is null for the first call, which only `dropped`
// carries on: one that never reached a daemon is no restart.
const attempt = async (
  r: Run,
  request: Record<string, unknown>,
  backoff: number | null,
): Promise<{ result: unknown } | null> => {
  try {
    return { result: await r.control(request, r.signal) };
  } catch (error) {
    const kind = controlLost.kindOf(error);
    const carried = kind === 'dropped' || (kind === 'unreachable' && backoff !== null);
    if (!carried || isAborted(r.signal)) throw error;
  }
  const left = r.deadline - clock.now();
  if (left <= 0) return null;
  const wait = backoff ?? firstBackoffMs;
  await clock.sleep(Math.min(wait, left), r.signal);
  if (isAborted(r.signal)) throw cancelled();
  const after = r.deadline - clock.now();
  if (after <= 0) return null;
  const again = r.calls.again({ timeoutMs: Math.max(1, Math.ceil(after)), since: r.since });
  return attempt(r, again, Math.min(wait * 2, maxBackoffMs));
};

// The answer, or null when the daemon was not back within `budgetMs` of the first call.
const run = (
  control: Control,
  calls: Calls,
  budgetMs: number,
  signal?: AbortSignal,
): Promise<{ result: unknown } | null> => {
  const since = clock.now();
  const r = { control, calls, since, deadline: since + budgetMs, signal };
  return attempt(r, calls.first, null);
};

export const waitAgain: { run: typeof run; clock: WaitClock } = { run, clock };
