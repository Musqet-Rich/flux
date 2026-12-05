import type { FluxEvent, SessionState } from '@flux/protocol';

import { createEventLog } from '../src/create-event-log.ts';
import { createSessionStore } from '../src/create-session-store.ts';
import { DaemonError } from '../src/daemon-error.ts';
import type { Delivery, WakeTarget } from '../src/delivery/create-delivery.ts';
import { createDelivery } from '../src/delivery/create-delivery.ts';
import { openDatabase } from '../src/open-database.ts';
import { createReportStore } from '../src/chain-floor/create-report-store.ts';
import { createInboxStore } from '../src/routing/create-inbox-store.ts';
import { digestFlush } from '../src/routing/digest-flush.ts';
import { treeIndex } from '../src/tree/tree-index.ts';

type Inbox = ReturnType<typeof createInboxStore>;
type InboxEntry = ReturnType<Inbox['entries']>[number];
type NewEntry = Parameters<Inbox['add']>[0];
// Delivery (ADR 0042 § 7) over a real database: a `chain` manager `m` with a child `c`, a clock
// and timers the test moves (`advance`), and the manager's supervisor faked at its edge: it logs
// the wake's `msg.user` as the supervisor does and keeps the texts it was sent.

export interface DeliveryHarness {
  log: ReturnType<typeof createEventLog>;
  // The sessions and `report` modes § 6's digest flush reads (routing/digest-flush.ts).
  sessions: ReturnType<typeof createSessionStore>;
  reports: ReturnType<typeof createReportStore>;
  delivery: Delivery;
  // The manager's supervisor's answers to the send gate, and how it refuses the wake: with
  // `conflict`, or a failure of its own (a spawn that throws); null to take it.
  manager: { state: SessionState; unconsumed: boolean; refuse: 'conflict' | 'broken' | null };
  sent: string[];
  // Every timer delay asked for.
  delays: number[];
  // The operator's `routing` setting (§ 15), which a test may switch off.
  routing: { on: boolean };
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

const stores = (clock: { t: number }) => {
  const db = openDatabase(':memory:');
  const date = (): Date => new Date(clock.t);
  const log = createEventLog({ db, now: date });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq, now: date });
  sessions.create(record('m'));
  sessions.create(record('c', 'm'));
  return { log, sessions, inbox: createInboxStore(db, date), reports: createReportStore(db) };
};

// Adds an entry to `m`'s inbox and emits its `routed` event, as the router does.
const adder =
  (
    log: ReturnType<typeof createEventLog>,
    inbox: ReturnType<typeof stores>['inbox'],
    delivery: Delivery,
  ) =>
  (entry: Partial<NewEntry> & { id: string }): void => {
    let routed: FluxEvent | null = null;
    inbox.add(
      { manager: 'm', child: 'c', kind: 'done', waking: true, text: 'x', ...entry },
      (s) => {
        routed = log.append('c', {
          type: 'routed',
          payload: { target: 'm', entryId: s.id, kind: s.kind, waking: s.waking },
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

export const deliveryHarness = (chainGate = true): DeliveryHarness => {
  const clock = { t: Date.UTC(2026, 11, 4, 10) };
  const { log, sessions, inbox, reports } = stores(clock);
  const { schedule, advance, delays } = timers(clock);
  const routing = { on: true };
  const settings = { getRouting: () => routing.on };
  const now = (): number => clock.t;
  const flush = digestFlush({ tree: () => treeIndex(sessions), inbox, reports, now });
  const delivery = createDelivery({ log, sessions, inbox, settings, flush, now, schedule });
  const append = (session: string, type: string, payload: unknown): FluxEvent => {
    const event = log.append(session, { type, payload } as never);
    delivery.observe(event);
    return event;
  };
  const manager: DeliveryHarness['manager'] = { state: 'idle', unconsumed: false, refuse: null };
  const sent: string[] = [];
  const target = fakeTarget(manager, sent, append);
  const emit = (e: FluxEvent): void => {
    delivery.observe(e);
  };
  delivery.connect({ emit, supervisor: () => target, chainGate });
  const add = adder(log, inbox, delivery);
  const turn = (ended: object = {}): void => {
    append('m', 'turn.started', { provenance: ['wake'] });
    append('m', 'turn.ended', ended);
    append('m', 'session.state', { state: 'idle' });
  };
  const entries = (): InboxEntry[] => inbox.entries('m', all);
  const states = (): Record<string, string> =>
    Object.fromEntries(entries().map((e) => [e.id, e.state]));
  return {
    log,
    sessions,
    reports,
    delivery,
    manager,
    sent,
    delays,
    routing,
    add,
    append,
    turn,
    advance,
    states,
    entries,
  };
};
