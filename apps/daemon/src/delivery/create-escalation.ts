import type { FluxEvent, FluxSettings, HarnessKind, KnownEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { EventLog } from '../create-event-log.ts';
import type { SessionStore } from '../create-session-store.ts';
import type { InboxStore } from '../routing/create-inbox-store.ts';
import type { InboxEntry } from '../routing/inbox-entry.ts';
import type { PushFold } from '../routing/create-push-fold.ts';
import { createPushFold } from '../routing/create-push-fold.ts';
import type { RateHolds } from './rate-holds.ts';
import { rateHolds } from './rate-holds.ts';
import { stuckClock } from './stuck-clock.ts';
import { escalationSides } from './escalation-sides.ts';

// § 10's escalation, the safety valve (ADR 0042), run with the storms (create-storms.ts) for
// delivery. Every 30 seconds while `live` (the chain gate open and routing on) it looks at each
// live `chain` manager's open entries (stuck-clock.ts): a routed ask past its last call goes to
// the phone whatever the chain is doing; a stuck waking entry goes too, unless the manager's
// breaker is tripped (§ 11 then escalates it, in its batches). An ask goes with every copy of it,
// pushed once. Each leaves as `escalated` (reason `last_call` or `stuck`, on the child's log), is
// pushed under its own notify toggle unless the phone already has it, and leaves the manager a
// digest note so its next wake says so. A manager held by a rate limit for over 10 minutes with a
// waking entry queued pushes once per hold, as `rate_limited` (on the manager's log). Pushes go
// through § 10's fold (create-push-fold.ts). With the chain gate closed nothing is ever live, so the
// timer does nothing. Last calls are kept in memory, from the `ask` events seen live; a restart
// aborts open asks anyway (§ 12).

export interface EscalationOptions {
  log: EventLog;
  sessions: SessionStore;
  inbox: InboxStore;
  settings: { get: () => FluxSettings };
  now: () => number;
  schedule: (run: () => void, ms: number) => { cancel: () => void };
  // Shared with the router's override pushes (open-routing.ts); its own without one.
  fold?: PushFold;
}

export interface EscalationEdges {
  emit: (event: FluxEvent) => void;
  push: ((message: { session: string; type: string; summary: string }) => Promise<void>) | null;
  live: () => boolean;
  // The manager's breaker is tripped (§ 11).
  paused: (manager: string) => boolean;
}

export interface Escalation {
  connect: (edges: EscalationEdges) => void;
  observe: (event: FluxEvent) => void;
  stop: () => void;
}

const tickMs = 30_000;
const holdPushMs = 10 * 60_000;

interface State {
  o: EscalationOptions & { fold: PushFold };
  edges: EscalationEdges | null;
  lastCalls: Map<string, number>;
  holds: RateHolds;
  // Per manager, the start of the hold it was last pushed about (`rate_limited`).
  told: Map<string, number>;
  timer: { cancel: () => void } | null;
}

const harnessOf = (s: State, session: string): HarnessKind | null => {
  try {
    return s.o.sessions.get(session).harness;
  } catch {
    return null;
  }
};

// The paced wake an in-flight entry is bound to, read from its `wake` row.
const wakeOf = (log: EventLog, manager: string, e: InboxEntry) => {
  if (e.wakeSeq === null) return null;
  const [row] = log.read(manager, e.wakeSeq - 1, 1).events;
  if (row?.seq !== e.wakeSeq || !fluxEvent.isKnown(row) || row.type !== 'wake') return null;
  return { at: Date.parse(row.ts), ride: row.payload.operator === true };
};

const sweepManager = (s: State, edges: EscalationEdges, manager: string, t: number): void => {
  const riding = (e: InboxEntry): boolean =>
    e.state === 'in_flight' && wakeOf(s.o.log, e.manager, e)?.ride === true;
  const sides = escalationSides(s.o, edges, riding);
  const harness = harnessOf(s, manager);
  const holds = harness === null ? [] : s.holds.until(harness, t);
  const hold = harness === null ? null : s.holds.running(harness, t);
  const open = s.o.inbox.entries(manager, ['queued', 'in_flight']);
  const waiting = open.filter((e) => e.waking && e.state === 'queued').length;
  const due = hold !== null && t - hold.from >= holdPushMs && s.told.get(manager) !== hold.from;
  if (due && waiting > 0) {
    s.told.set(manager, hold.from);
    sides.rateLimited(manager, waiting);
  }
  const paused = edges.paused(manager);
  for (const e of open) {
    const wake = e.state === 'in_flight' ? wakeOf(s.o.log, manager, e) : null;
    const rides = wake?.ride === true;
    const call = e.askId === null ? undefined : s.lastCalls.get(e.askId);
    if (!rides && call !== undefined && t >= call) sides.escalate(e, 'last_call');
    else if (!paused && stuckClock.stuck(e, { now: t, holds, wake })) {
      sides.escalate(e, 'stuck');
    }
  }
};

const sweep = (s: State): void => {
  const edges = s.edges;
  if (edges === null || !edges.live()) return;
  const t = s.o.now();
  const managers = s.o.sessions.list().filter((m) => m.chain === true && m.archived !== true);
  for (const m of managers) sweepManager(s, edges, m.session, t);
};

const arm = (s: State): void => {
  s.timer = s.o.schedule(() => {
    try {
      sweep(s);
    } catch (error) {
      console.error(`flux daemon: escalation sweep failed: ${String(error)}`);
    }
    arm(s);
  }, tickMs);
};

const observe = (s: State, event: KnownEvent): void => {
  if (event.type === 'rate_limit') {
    const harness = harnessOf(s, event.session);
    if (harness !== null) s.holds.observe(harness, event.payload.windows, Date.parse(event.ts));
  } else if (event.type === 'ask') {
    const { askId, timeoutAt } = event.payload;
    s.lastCalls.set(askId, stuckClock.lastCallAt(Date.parse(event.ts), Date.parse(timeoutAt)));
  } else if (event.type === 'ask.answered') s.lastCalls.delete(event.payload.askId);
};

export const createEscalation = (given: EscalationOptions): Escalation => {
  const o = { ...given, fold: given.fold ?? createPushFold(given) };
  const s: State = {
    o,
    edges: null,
    lastCalls: new Map(),
    holds: rateHolds(),
    told: new Map(),
    timer: null,
  };
  return {
    connect: (edges) => {
      s.edges = edges;
      if (s.timer === null) arm(s);
    },
    observe: (event) => {
      if (fluxEvent.isKnown(event)) observe(s, event);
    },
    stop: () => {
      s.timer?.cancel();
      s.timer = null;
      o.fold.stop();
    },
  };
};
