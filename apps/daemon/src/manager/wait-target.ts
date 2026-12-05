import type { KnownEvent } from '@flux/protocol';

import { lastReport } from '../attention/last-report.ts';
import type { SessionRecord } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import type { ManagerControlOptions, ManagerRequest } from './manager-types.ts';
import type { WaitOutcome } from './render-wait.ts';
import { renderWait } from './render-wait.ts';
import type { WaitEnd, WaitUntil } from './wait-met.ts';
import { waitMet } from './wait-met.ts';
import { waitPending } from './wait-pending.ts';

// `flux_session_wait` (ADR 0046 § 1): blocks the manager's turn until the target is idle, has an
// open ask, or reports done or blocked, or until it returns early, times out or the call is
// cancelled (the MCP cancel drops the control connection, which aborts `signal`). It costs nothing
// while it waits: each event logged for the target (create-session-waits.ts) wakes one look, run
// as a microtask so whatever the emitter is in the middle of (a turn's end, a close) has finished
// first. An archive logs no event, so the archive op wakes the wait itself. Its only timers are
// the deadline and, while the target is idle with a write still waiting for a turn, a recheck once
// the turn binder's settle window has passed, since that window may forget a write folded into the
// last turn without logging anything (delivery/send-gate.ts rechecks for the same reason).
//
// A wait changes nothing (no audit, no row, no state), so a client may issue the same one again,
// with what is left of its timeout, after its connection drops; nothing here remembers the first.

type WaitRequest = Extract<ManagerRequest, { type: 'session.wait' }>;

export interface WaitAnswer {
  outcome: WaitOutcome;
  text: string;
}

const maxMs = 60 * 60_000;
const defaultMs = 10 * 60_000;
// The binder's settle window (supervisor-turns.ts, 30 seconds) and a margin.
const recheckMs = 35_000;

interface Looked {
  end: WaitEnd | null;
  record: SessionRecord;
  pending: string[];
}

interface Waiting {
  options: ManagerControlOptions;
  until: WaitUntil;
  session: string;
  started: number;
  // The first done or blocked report logged since the wait began.
  reported: 'done' | 'blocked' | null;
}

const look = (w: Waiting): Looked => {
  const record = w.options.sessions.get(w.session);
  const pending = waitPending.of(w.options, record);
  const end = waitMet.ended({
    until: w.until,
    archived: record.archived,
    state: record.state,
    pending: pending.length > 0,
    asking: w.options.asks.openFor(w.session).length > 0,
    reported: w.reported,
  });
  return { end, record, pending };
};

const answer = (w: Waiting, outcome: WaitOutcome, seen: Looked): WaitAnswer => {
  const now = Date.now();
  const { record, pending } = seen;
  const text = renderWait({
    outcome,
    until: w.until,
    target: w.session,
    waitedMs: now - w.started,
    state: record.state,
    archived: record.archived,
    pending,
    asks: w.options.asks.openFor(w.session),
    report: w.options.lastReports?.get(w.session) ?? null,
    now,
  });
  return { outcome, text };
};

// A done or blocked report from the target itself is remembered, so one logged and followed by
// another event before the look still counts.
const noteReport = (w: Waiting, event: KnownEvent | null): void => {
  const kind = event === null ? undefined : lastReport.of(event)?.kind;
  if (w.reported === null && (kind === 'done' || kind === 'blocked')) w.reported = kind;
};

// What a blocked wait holds until it ends: its timers, its watch and its listener on the signal.
interface Held {
  deadline?: NodeJS.Timeout;
  recheck?: NodeJS.Timeout;
  stop?: () => void;
  cancel?: () => void;
}

const release = (held: Held, signal?: AbortSignal): void => {
  clearTimeout(held.deadline);
  clearTimeout(held.recheck);
  held.stop?.();
  if (held.cancel !== undefined) signal?.removeEventListener('abort', held.cancel);
};

// Every look runs from a timer, a microtask or the fan-out, where a throw (a session row gone, say)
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
        const seen = look(w);
        const ended = outcome() ?? seen.end;
        clearTimeout(held.recheck);
        if (ended === null && seen.record.state === 'idle' && seen.pending.length > 0) {
          held.recheck = setTimeout(end, recheckMs, () => null);
        }
        if (ended === null) return;
        settled = true;
        release(held, signal);
        resolve(answer(w, ended, seen));
      } catch (error) {
        settled = true;
        release(held, signal);
        reject(error instanceof Error ? error : new DaemonError('internal', String(error)));
      }
    };
    held.cancel = () => {
      end(() => 'cancelled');
    };
    // Null is the archive op starting (session-lifecycle.ts): it ends the wait before the agent's
    // close reads as the session going idle.
    held.stop = watch(w.session, (event) => {
      if (event === null) end(() => 'archived');
      else {
        noteReport(w, event);
        queueMicrotask(() => {
          end(() => null);
        });
      }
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
    started: Date.now(),
    reported: null,
  };
  const first = look(w);
  if (first.end !== null) return answer(w, first.end, first);
  return block(w, ms, signal);
};
