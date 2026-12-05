import type { FluxEvent, SessionState } from '@flux/protocol';

import type { EventLog } from '../src/create-event-log.ts';
import { createEventLog } from '../src/create-event-log.ts';
import { createSessionStore } from '../src/create-session-store.ts';
import { DaemonError } from '../src/daemon-error.ts';
import type { Delivery, WakeTarget } from '../src/delivery/create-delivery.ts';
import { createDelivery } from '../src/delivery/create-delivery.ts';
import { restartPause } from '../src/delivery/restart-pause.ts';
import { openDatabase } from '../src/open-database.ts';
import { nudgeSettings } from './nudge-harness.ts';
import { flushRig } from './flush-rig.ts';
import type { InboxStore } from '../src/routing/create-inbox-store.ts';
import { createInboxStore } from '../src/routing/create-inbox-store.ts';

type InboxEntry = ReturnType<InboxStore['entries']>[number];
type NewEntry = Parameters<InboxStore['add']>[0];

// Delivery (ADR 0042 § 7) over a real database: a `chain` manager `m` with a child `c`, a clock
// and timers the test moves (`advance`), and the manager's supervisor faked at its edge: it logs
// the wake's `msg.user` as the supervisor does and keeps the texts it was sent.

export interface DeliveryHarness {
  db: ReturnType<typeof openDatabase>;
  log: EventLog;
  sessions: ReturnType<typeof createSessionStore>;
  inbox: ReturnType<typeof createInboxStore>;
  now: () => number;
  // The `report` modes § 6's digest flush reads (routing/digest-flush.ts).
  reports: ReturnType<typeof flushRig>['reports'];
  delivery: Delivery;
  // The manager's supervisor's answers to the send gate, and how it refuses the wake: with
  // `conflict`, or a failure of its own (a spawn that throws); null to take it.
  manager: { state: SessionState; unconsumed: boolean; refuse: 'conflict' | 'broken' | null };
  sent: string[];
  // Every timer delay asked for.
  delays: number[];
  // The operator hold on `m` as delivery's gate sees it (§ 5): none, a send's (only the relay
  // entries, named by id, go) or an interrupt's (nothing goes); relays skip the spacing.
  hold: { kind: 'none' | 'send' | 'interrupt'; relays: string[] };
  // The operator's `routing` setting (§ 15), which a test may switch off.
  routing: { on: boolean };
  // The operator's notify toggles, which a test may change, and what went to the phone.
  flux: typeof nudgeSettings;
  pushes: { session: string; type: string; summary: string }[];
  // Times the tree rows were told their chips may have moved.
  // `fail`: the next tree change throws, as a fault in the tree rows would.
  treeChanges: { count: number; fail: boolean };
  // Adds an entry to `m`'s inbox and emits its `routed` event.
  add: (entry: Partial<NewEntry> & { id: string }) => void;
  // Appends to a session's log and emits it.
  append: (session: string, type: string, payload: unknown) => FluxEvent;
  // The wake's turn on `m`: started, then `turn.ended` with `ended`, then idle.
  turn: (ended?: object) => void;
  // Moves the clock and fires every timer that is due.
  advance: (ms: number) => void;
  states: () => Record<string, string>;
  entries: () => InboxEntry[];
  // The daemon restarts (ADR 0042 § 12): this delivery stops, and a new harness opens over the
  // same database at the same time, its delivery connected and nothing else done.
  restart: () => DeliveryHarness;
}

const all = ['queued', 'in_flight', 'delivered', 'escalated', 'superseded', 'dropped'] as const;

const record = (session: string, parent?: string) => ({
  session,
  title: session === 'c' ? 'Captain' : session,
  repo: '/r',
  worktree: `/w/${session}`,
  branch: 'b',
  base: 'HEAD',
  harness: 'claude' as const,
  ...(parent === undefined ? { manager: true, chain: true } : { parent }),
});

interface Pending {
  at: number;
  run: () => void;
  live: boolean;
}

const timers = (clock: { t: number }) => {
  const pending: Pending[] = [];
  const delays: number[] = [];
  const schedule = (run: () => void, ms: number) => {
    delays.push(ms);
    const timer = { at: clock.t + ms, run, live: true };
    pending.push(timer);
    return {
      cancel: () => {
        timer.live = false;
      },
    };
  };
  const advance = (ms: number): void => {
    clock.t += ms;
    const due = pending.filter((p) => p.live && p.at <= clock.t);
    for (const p of due) p.live = false;
    for (const p of due) p.run();
  };
  return { schedule, advance, delays };
};

const stores = (clock: { t: number }, reopened?: ReturnType<typeof openDatabase>) => {
  const db = reopened ?? openDatabase(':memory:');
  const date = (): Date => new Date(clock.t);
  const log = createEventLog({ db, now: date });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq, now: date });
  if (reopened === undefined) {
    sessions.create(record('m'));
    sessions.create(record('c', 'm'));
  }
  const inbox = createInboxStore(db, date);
  const now = (): number => clock.t;
  return { db, log, sessions, inbox, now, ...flushRig(db, sessions, inbox, now) };
};

// Adds an entry to its manager's inbox (`m` unless given) and emits its `routed` event on its
// child's log, as the router does: one copy at a time.
const adder =
  (log: EventLog, inbox: ReturnType<typeof stores>['inbox'], delivery: Delivery) =>
  (entry: Partial<NewEntry> & { id: string }): void => {
    let routed: FluxEvent | null = null;
    inbox.add(
      { manager: 'm', child: 'c', kind: 'done', waking: true, text: 'x', ...entry },
      (s) => {
        routed = log.append(s.child, {
          type: 'routed',
          payload: { target: s.manager, entryId: s.id, kind: s.kind, waking: s.waking },
        });
      },
    );
    if (routed !== null) delivery.observe(routed);
  };

// The manager's supervisor at its edge: it logs the wake's `msg.user`, or refuses as told.
const fakeTarget = (
  manager: DeliveryHarness['manager'],
  sent: string[],
  append: DeliveryHarness['append'],
): WakeTarget => ({
  send: (text) => {
    if (manager.refuse === 'conflict') return Promise.reject(new DaemonError('conflict', 'no'));
    if (manager.refuse === 'broken') {
      return Promise.reject(new DaemonError('agent_unavailable', 'spawn'));
    }
    sent.push(text);
    return Promise.resolve(append('m', 'msg.user', { text }).seq);
  },
  state: () => manager.state,
  unconsumed: () => manager.unconsumed,
});

// `m`'s entries in every state, and each one's state by id.
const listing = (inbox: ReturnType<typeof stores>['inbox']) => {
  const entries = (): InboxEntry[] => inbox.entries('m', all);
  const states = (): Record<string, string> =>
    Object.fromEntries(entries().map((e) => [e.id, e.state]));
  return { entries, states };
};

// The phone and the tree rows, as delivery's sinks reach them.
const phone = () => {
  const pushes: DeliveryHarness['pushes'] = [];
  const treeChanges = { count: 0, fail: false };
  const push = (message: DeliveryHarness['pushes'][number]): Promise<void> => {
    pushes.push(message);
    return Promise.resolve();
  };
  const treeChanged = (): void => {
    treeChanges.count += 1;
    if (treeChanges.fail) throw new TypeError('tree rows failed');
  };
  return { pushes, treeChanges, push, treeChanged };
};

// The wake's turn on `m`: started, then `turn.ended` with `ended`, then idle.
const wakeTurn =
  (append: DeliveryHarness['append']) =>
  (ended: object = {}): void => {
    append('m', 'turn.started', { provenance: ['wake'] });
    append('m', 'turn.ended', ended);
    append('m', 'session.state', { state: 'idle' });
  };

// The operator hold's pass (§ 5, hold/hold-gate.ts), as the test sets it.
const holdGate = () => {
  const held: DeliveryHarness['hold'] = { kind: 'none', relays: [] };
  const pass = (_manager: string, queued: readonly InboxEntry[]) => {
    const relays =
      held.kind === 'interrupt' ? [] : queued.filter((e) => held.relays.includes(e.id));
    const none = held.kind === 'none';
    return { held: !none, all: none ? queued : relays, relays };
  };
  return { held, hold: pass };
};

// The operator's settings, which a test may change.
const settingsOf = () => {
  const routing = { on: true };
  const flux = { ...nudgeSettings };
  return { routing, flux, settings: { get: () => flux, getRouting: () => routing.on } };
};

// Appends to a session's log and has delivery read it.
const appender =
  (log: EventLog, delivery: Delivery): DeliveryHarness['append'] =>
  (session, type, payload) => {
    const event = log.append(session, { type, payload } as never);
    delivery.observe(event);
    return event;
  };

// The manager's supervisor faked at its edge, its answers and what it was sent.
const managerOf = (append: DeliveryHarness['append']) => {
  const manager: DeliveryHarness['manager'] = { state: 'idle', unconsumed: false, refuse: null };
  const sent: string[] = [];
  return { manager, sent, target: fakeTarget(manager, sent, append) };
};

export const deliveryHarness = (
  chainGate = true,
  from?: { db: ReturnType<typeof openDatabase>; t: number },
): DeliveryHarness => {
  const clock = { t: from?.t ?? Date.UTC(2026, 11, 4, 10) };
  const stored = stores(clock, from?.db);
  const { db, log, sessions, inbox, now, flush } = stored;
  const { schedule, advance, delays } = timers(clock);
  const { routing, flux, settings } = settingsOf();
  const { held, hold } = holdGate();
  const options = { db, log, sessions, inbox, settings, flush, pause: restartPause(db), hold };
  const delivery = createDelivery({ ...options, now, schedule });
  const append = appender(log, delivery);
  const { manager, sent, target } = managerOf(append);
  const { pushes, treeChanges, push, treeChanged } = phone();
  delivery.connect({
    emit: delivery.observe,
    supervisor: () => target,
    push,
    treeChanged,
    chainGate,
  });
  const add = adder(log, inbox, delivery);
  const turn = wakeTurn(append);
  const { entries, states } = listing(inbox);
  return {
    ...stored,
    delivery,
    manager,
    sent,
    delays,
    hold: held,
    routing,
    flux,
    pushes,
    treeChanges,
    add,
    append,
    turn,
    advance,
    states,
    entries,
    restart: () => {
      delivery.stop();
      return deliveryHarness(chainGate, { db, t: clock.t });
    },
  };
};
