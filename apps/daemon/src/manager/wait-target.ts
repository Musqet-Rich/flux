import type { KnownEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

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
// first. What logs no event wakes it too: an archive once it has succeeded, and the supervisor
// letting go of writes no turn took. Its one timer is the deadline.
//
// A wait changes nothing (no audit, no row, no state), so it is safe to re-issue: the manager may
// simply call it again, and nothing here remembers the first. One the tool re-issues after a daemon
// restart (wait-again.ts) says when the first began (`since`): its wait counts from then, and a done
// or blocked report logged since then counts as if this wait had seen it, read back from the
// target's log, so one followed by other reports during the gap still counts.

type WaitRequest = Extract<ManagerRequest, { type: 'session.wait' }>;

export interface WaitAnswer {
  outcome: WaitOutcome;
  text: string;
}

const maxMs = 60 * 60_000;
const defaultMs = 10 * 60_000;
// The most reports a re-issued wait reads back; a target reports far less than this in an hour.
const sinceLimit = 500;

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
        const seen = look(w);
        // What the session shows wins: a wait met as its deadline or cancel comes says so.
        const ended = seen.end ?? outcome();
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

// A re-issued wait's first done or blocked report logged since `since`, read from the target's log
// (its newest `sinceLimit` reports, far more than an hour holds), so one followed by other reports
// during the gap still counts.
const reportedSince = (
  options: ManagerControlOptions,
  session: string,
  since: number | undefined,
): Waiting['reported'] => {
  if (since === undefined) return null;
  const after = new Date(since - 1).toISOString();
  const kinds = options.log
    .newest({ types: ['notify'], session, after, limit: sinceLimit })
    .map((event) => (fluxEvent.isKnown(event) ? lastReport.of(event)?.kind : undefined))
    .filter((kind) => kind === 'done' || kind === 'blocked');
  return kinds.at(-1) ?? null;
};

export const waitTarget = async (
  options: ManagerControlOptions,
  request: WaitRequest,
  target: SessionRecord,
  signal?: AbortSignal,
): Promise<WaitAnswer> => {
  const ms = Math.min(request.timeoutMs ?? defaultMs, maxMs);
  const now = Date.now();
  // A `since` is held between an hour back (the longest a wait runs) and now.
  const since =
    request.since === undefined ? undefined : Math.min(Math.max(request.since, now - maxMs), now);
  const w: Waiting = {
    options,
    until: request.until,
    session: target.session,
    started: since ?? now,
    reported: reportedSince(options, target.session, since),
  };
  const first = look(w);
  if (first.end !== null) return answer(w, first.end, first);
  return block(w, ms, signal);
};
