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
import type { DownOptions, ManagerDown } from './manager-down.ts';
import { managerDown } from './manager-down.ts';

// § 10's escalation, the safety valve (ADR 0042), run with the storms (create-storms.ts) for
// delivery. Every 30 seconds while `live` (the chain gate open and routing on) it looks at each
// live `chain` manager's open entries (stuck-clock.ts): a stuck waking entry goes to the phone,
// unless the manager's breaker is tripped (§ 11 then escalates it, in its batches). It leaves as
// `escalated` (reason `stuck`, on the child's log), is pushed under its own notify toggle unless
// the phone already has it, and leaves the manager a digest note so its next wake says so. Routed
// asks, and their last calls, went with `flux_ask` (ADR 0063 slice 9).
// A harness held by a rate limit for over 10 minutes pushes once per hold, naming its managers
// with a waking entry queued, as `rate_limited` (on each one's log). A breaker reset restarts the
// clocks of that manager's entries. These pushes, and § 11's storm pushes, go through § 10's fold
// (create-push-fold.ts). With the chain gate closed nothing is ever live, so the timer does
// nothing. A manager whose wake turn crashed is marked `down` here (manager-down.ts),
// its entries sent on to its next live ancestor or to the phone as `parent_down`.

export interface EscalationOptions extends DownOptions {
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
  // The manager's breaker is tripped (§ 11), or § 12's deliveries pause is set.
  paused: (manager: string) => boolean;
  // § 12's deliveries pause is set: no `rate_limited` push either.
  restartPaused?: () => boolean;
  // A manager was marked `down` or came back (manager-down.ts), and delivery's look at an inbox.
  changed?: () => void;
  poke?: (manager: string) => void;
}

export interface Escalation {
  connect: (edges: EscalationEdges) => void;
  observe: (event: FluxEvent) => void;
  // Sends a push through § 10's fold (§ 11's storm pushes); false with nowhere to send it.
  send: (message: { session: string; type: string; summary: string }) => boolean;
  // The manager's tripped breaker was reset: its entries' clocks start again now (§ 12 resets
  // every clock when deliveries resume, the same way), so its backlog doesn't all go at once.
  reset: (manager: string) => void;
  // The manager's process exited during a wake turn, nobody causing it (§ 10): it is `down`.
  down: (manager: string) => void;
  // Anything folded goes now, rather than being lost with its timer.
  stop: () => void;
}

const tickMs = 30_000;
const holdPushMs = 10 * 60_000;

interface State {
  o: EscalationOptions & { fold: PushFold };
  edges: EscalationEdges | null;
  holds: RateHolds;
  // Per harness, the start of the hold the phone was last told about (`rate_limited`).
  told: Map<HarnessKind, number>;
  // When each manager's breaker was last reset (§ 11): no clock runs from before that.
  floors: Map<string, number>;
  timer: { cancel: () => void } | null;
  down: ManagerDown;
}

const harnessOf = (s: State, session: string): HarnessKind | null => {
  try {
    return s.o.sessions.get(session).harness;
  } catch {
    return null;
  }
};

// The wake an in-flight entry is bound to, read from its `wake` row.
const wakeOf = (log: EventLog, manager: string, e: InboxEntry) => {
  if (e.wakeSeq === null) return null;
  const [row] = log.read(manager, e.wakeSeq - 1, 1).events;
  if (row?.seq !== e.wakeSeq || !fluxEvent.isKnown(row) || row.type !== 'wake') return null;
  return { at: Date.parse(row.ts), ride: row.payload.operator === true };
};

const sidesOf = (s: State, edges: EscalationEdges) => escalationSides(s.o, edges);

const sweepManager = (s: State, edges: EscalationEdges, manager: string, t: number): void => {
  const sides = sidesOf(s, edges);
  const harness = harnessOf(s, manager);
  const holds = harness === null ? [] : s.holds.until(harness, t);
  const paused = edges.paused(manager);
  const floor = s.floors.get(manager) ?? 0;
  for (const e of s.o.inbox.entries(manager, ['queued', 'in_flight'])) {
    const wake = e.state === 'in_flight' ? wakeOf(s.o.log, manager, e) : null;
    if (stuckClock.spent(e)) sides.spent(e);
    else if (!paused && stuckClock.stuck(e, { now: t, holds, wake, floor })) {
      sides.escalate(e, 'stuck');
    }
  }
};

interface Held {
  from: number;
  held: { session: string; waiting: number }[];
}

// Each harness held for over 10 minutes and not yet told, with its managers that have a waking
// entry queued.
const heldHarnesses = (s: State, managers: string[], t: number): Map<HarnessKind, Held> => {
  const due = new Map<HarnessKind, Held>();
  for (const manager of managers) {
    const harness = harnessOf(s, manager);
    const hold = harness === null ? null : s.holds.running(harness, t);
    if (harness === null || hold === null || t - hold.from < holdPushMs) continue;
    if (s.told.get(harness) === hold.from) continue;
    const waiting = s.o.inbox.entries(manager, ['queued']).filter((e) => e.waking).length;
    const group = due.get(harness) ?? { from: hold.from, held: [] };
    if (waiting > 0) group.held.push({ session: manager, waiting });
    due.set(harness, group);
  }
  return due;
};

const rateLimited = (s: State, edges: EscalationEdges, managers: string[], t: number): void => {
  for (const [harness, group] of heldHarnesses(s, managers, t)) {
    if (group.held.length === 0) continue;
    s.told.set(harness, group.from);
    sidesOf(s, edges).rateLimited(group.held);
  }
};

const sweep = (s: State): void => {
  const edges = s.edges;
  if (edges === null || !edges.live()) return;
  const t = s.o.now();
  const live = s.o.sessions.list().filter((m) => m.chain === true && m.archived !== true);
  const managers = live.map((m) => m.session);
  if (edges.restartPaused?.() !== true) rateLimited(s, edges, managers, t);
  for (const m of managers) sweepManager(s, edges, m, t);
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
  }
};

const stateOf = (o: State['o']): State => ({
  o,
  edges: null,
  holds: rateHolds(),
  told: new Map(),
  floors: new Map(),
  timer: null,
  down: managerDown(o),
});

export const createEscalation = (given: EscalationOptions): Escalation => {
  const o = { ...given, fold: given.fold ?? createPushFold(given) };
  const s = stateOf(o);
  return {
    connect: (edges) => {
      s.edges = edges;
      if (s.timer === null) arm(s);
    },
    observe: (event) => {
      if (!fluxEvent.isKnown(event)) return;
      observe(s, event);
      if (s.edges !== null) s.down.observe(event, s.edges);
    },
    send: (message) => {
      const push = s.edges?.push ?? null;
      if (push === null) return false;
      o.fold.send(push, message);
      return true;
    },
    reset: (manager) => {
      s.floors.set(manager, o.now());
    },
    down: (manager) => {
      const edges = s.edges;
      if (edges !== null && edges.live()) s.down.mark(manager, edges, sidesOf(s, edges).alone);
    },
    stop: () => {
      s.timer?.cancel();
      s.timer = null;
      o.fold.stop();
    },
  };
};
