import type { KnownEvent } from '@flux/protocol';

import { lastReport } from '../attention/last-report.ts';
import type { SessionRecord } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import type { ManagerControlOptions } from './manager-types.ts';
import type { WaitEnd, WaitOutcome, WaitUntil } from './wait-met.ts';
import { waitMet } from './wait-met.ts';
import { waitPending } from './wait-pending.ts';

// `flux send --wait` (script-wait.ts, ADR 0059) waits through this, the daemon's side of the
// manager wait ADR 0063 removed as a tool (ADR 0046 § 1): it blocks until the target is idle, has
// an open ask, or reports done or blocked, or until it returns early, times out or the caller goes
// (the dropped control connection aborts `signal`). It costs nothing while it waits: each event
// logged for the target (create-session-waits.ts) wakes one look, run as a microtask so whatever
// the emitter is in the middle of (a turn's end, a close) has finished first. What logs no event
// wakes it too: an archive once it has succeeded, and the supervisor letting go of writes no turn
// took. Its one timer is the deadline. A wait changes nothing (no audit, no row, no state).

// The target is the record waitTarget is handed.
export interface WaitRequest {
  until: WaitUntil;
  timeoutMs?: number;
}

export interface WaitAnswer {
  outcome: WaitOutcome;
}

const maxMs = 60 * 60_000;
const defaultMs = 10 * 60_000;

interface Waiting {
  options: ManagerControlOptions;
  until: WaitUntil;
  session: string;
  // The first done or blocked report logged since the wait began.
  reported: 'done' | 'blocked' | null;
}

const look = (w: Waiting): WaitEnd | null => {
  const record = w.options.sessions.get(w.session);
  const pending = waitPending.of(w.options, record);
  return waitMet.ended({
    until: w.until,
    archived: record.archived,
    state: record.state,
    pending: pending.length > 0,
    asking: w.options.asks.openFor(w.session).length > 0,
    reported: w.reported,
  });
};

const answer = (outcome: WaitOutcome): WaitAnswer => ({ outcome });

// A done or blocked report from the target itself is remembered, so one logged and followed by
// another event before the look still counts.
const noteReport = (w: Waiting, event: KnownEvent | 'archived' | 'settled'): void => {
  const kind = typeof event === 'string' ? undefined : lastReport.of(event)?.kind;
  if (w.reported === null && (kind === 'done' || kind === 'blocked')) w.reported = kind;
};

// What a blocked wait holds until it ends: its deadline, its watch and its listener on the signal.
interface Held {
  deadline?: NodeJS.Timeout;
  stop?: () => void;
  cancel?: () => void;
}

const release = (held: Held, signal?: AbortSignal): void => {
  clearTimeout(held.deadline);
  held.stop?.();
  if (held.cancel !== undefined) signal?.removeEventListener('abort', held.cancel);
};

// Every look runs from the deadline, a microtask or the fan-out, where a throw (a session row gone, say)
// would take the daemon down; it ends the wait with the error instead.
const block = (w: Waiting, ms: number, signal?: AbortSignal): Promise<WaitAnswer> => {
  const watch = w.options.waits?.watch;
  if (watch === undefined) throw new DaemonError('internal', 'session waits are not wired');
  return new Promise((resolve, reject) => {
    const held: Held = {};
    let settled = false;
    const end = (outcome: () => WaitOutcome | null): void => {
      if (settled) return;
      try {
        // What the session shows wins: a wait met as its deadline or cancel comes says so.
        const ended = look(w) ?? outcome();
        if (ended === null) return;
        settled = true;
        release(held, signal);
        resolve(answer(ended));
      } catch (error) {
        settled = true;
        release(held, signal);
        reject(error instanceof Error ? error : new DaemonError('internal', String(error)));
      }
    };
    held.cancel = () => {
      end(() => 'cancelled');
    };
    // A quiet wake (an archive under way) is noted and looked at only once the archive ends.
    held.stop = watch(w.session, (event, quiet) => {
      noteReport(w, event);
      if (quiet) return;
      queueMicrotask(() => {
        end(() => null);
      });
    });
    held.deadline = setTimeout(end, ms, () => 'timeout');
    signal?.addEventListener('abort', held.cancel, { once: true });
    if (signal?.aborted === true) held.cancel();
    else end(() => null);
  });
};

export const waitTarget = async (
  options: ManagerControlOptions,
  request: WaitRequest,
  target: SessionRecord,
  signal?: AbortSignal,
): Promise<WaitAnswer> => {
  const ms = Math.min(request.timeoutMs ?? defaultMs, maxMs);
  const w: Waiting = {
    options,
    until: request.until,
    session: target.session,
    reported: null,
  };
  const first = look(w);
  if (first !== null) return answer(first);
  return block(w, ms, signal);
};
