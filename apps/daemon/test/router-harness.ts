import type { FluxEvent, SessionState } from '@flux/protocol';

import type { EventLog } from '../src/create-event-log.ts';
import { createEventLog } from '../src/create-event-log.ts';
import type { SessionStore } from '../src/create-session-store.ts';
import { createSessionStore } from '../src/create-session-store.ts';
import { openManagerStores } from '../src/open-manager-stores.ts';
import { openDatabase } from '../src/open-database.ts';
import type { Router } from '../src/routing/create-router.ts';
import { createRouter } from '../src/routing/create-router.ts';
import { createRoutingMarks } from '../src/routing/create-routing-marks.ts';
import type { InboxEntry } from '../src/routing/inbox-entry.ts';
import type { SendFrom } from '../src/supervisor-types.ts';

// The router (ADR 0042 § 5) over a real database, fed every event appended through `append`, its
// emits collected. Tree: field marshal `fm` > generals `g`, `g2`; `g` > captains `c`, `c2`; `f` is
// flat; `o`, under `g`, runs on opencode.
// Entry ids are `e1`, `e2`, … in order.

// A write, sent to a session: build one with `op` (the operator's, marked as `agent.send` marks
// it), `self` (a nudge sequence's own row, unmarked) or `from` (a `chain` manager's, its
// `report_sends` row recorded).
// Each logs its row and returns its seq; `from` is the sender as the supervisor tags it.
export type Send = ((session: string) => number) & { from: SendFrom };

// `end`: `idle` (`turn.ended` then idle), `crash` (`ended` with no `turn.ended`), `close` (a close's
// idle) or `open` (left running).
export interface Turn {
  provenance?: string[];
  writes?: Send[];
  notifies?: { level: 'info' | 'done' | 'blocked'; summary: string }[];
  replies?: string[];
  end?: 'idle' | 'crash' | 'close' | 'open';
}

export interface RouterHarness {
  log: EventLog;
  sessions: SessionStore;
  router: Router;
  emitted: FluxEvent[];
  append: (session: string, type: string, payload: unknown) => FluxEvent;
  setState: (session: string, state: SessionState, reason?: string) => void;
  op: (text: string) => Send;
  self: (text: string) => Send;
  from: (manager: string, text: string, report?: 'each' | 'batch') => Send;
  // The same writes held by a nudge sequence (`deferred`), to go out later in a batch.
  held: Pick<RouterHarness, 'op' | 'from'>;
  turn: (session: string, t: Turn) => void;
  // `turn.ended`, then idle: the open turn ends.
  finish: (session: string) => void;
  // Marks a session `down` (§ 10).
  setDown: (session: string) => void;
  entries: (manager: string) => InboxEntry[];
  routed: (child: string) => unknown[];
  // Takes an entry out of `queued` (as an escalation does), so a later one cannot absorb it.
  escalate: (manager: string, id: string) => void;
  // Starts a wake on `manager` carrying these entries, as delivery does (logs its `wake` row).
  wake: (manager: string, ids: string[]) => void;
}

const tree: [string, string | undefined, boolean][] = [
  ['fm', undefined, true],
  ['g', 'fm', true],
  ['g2', 'fm', true],
  ['c', 'g', false],
  ['c2', 'g', false],
  ['f', undefined, false],
  ['o', 'g', false],
];

const all = ['queued', 'in_flight', 'delivered', 'escalated', 'superseded', 'dropped'] as const;

const seed = (sessions: SessionStore): void => {
  for (const [session, parent, chain] of tree) {
    const harness = session === 'o' ? ('opencode' as const) : ('claude' as const);
    sessions.create({
      session,
      title: session,
      repo: '/r',
      worktree: `/w/${session}`,
      branch: 'b',
      base: 'HEAD',
      harness,
      ...(parent === undefined ? {} : { parent }),
      ...(chain ? { manager: true, chain: true } : {}),
    });
  }
};

interface Wiring {
  log: EventLog;
  sessions: SessionStore;
  stores: ReturnType<typeof openManagerStores>;
  router: Router;
  emit: (event: FluxEvent) => void;
}

// The three kinds of write, each logged as a `msg.user` (its payload made by `row`) and marked as
// its send path marks it.
const senders = (
  append: (session: string, type: string, payload: unknown) => FluxEvent,
  router: Router,
  stores: Wiring['stores'],
  row: (text: string) => object,
) => {
  const logged = (session: string, text: string): number =>
    append(session, 'msg.user', row(text)).seq;
  const op = (text: string): Send =>
    Object.assign(
      (session: string) => {
        const seq = logged(session, text);
        router.operatorWrote(session, seq);
        return seq;
      },
      { from: 'operator' as const },
    );
  const self = (text: string): Send =>
    Object.assign((session: string) => logged(session, text), { from: 'other' as const });
  const from = (manager: string, text: string, report: 'each' | 'batch' = 'each'): Send =>
    Object.assign(
      (session: string) => {
        const seq = logged(session, text);
        stores.reports.recordSend(session, seq, { manager, report });
        return seq;
      },
      { from: { manager } },
    );
  return { op, self, from };
};

const driver = ({ log, sessions, stores, router, emit }: Wiring) => {
  const append = (session: string, type: string, payload: unknown): FluxEvent => {
    const event = log.append(session, { type, payload } as never);
    emit(event);
    return event;
  };
  const setState = (session: string, state: SessionState, reason?: string): void => {
    sessions.setState(session, state);
    append(session, 'session.state', { state, ...(reason === undefined ? {} : { reason }) });
  };
  const { op, self, from } = senders(append, router, stores, (text) => ({ text }));
  const held = senders(append, router, stores, (text) => ({ text, deferred: true }));
  const finish = (session: string): void => {
    append(session, 'turn.ended', {});
    setState(session, 'idle');
  };
  const ends = {
    idle: finish,
    crash: (session: string) => {
      setState(session, 'ended', 'agent exited with 1');
    },
    close: (session: string) => {
      setState(session, 'idle', 'agent closed');
    },
    open: () => {},
  };
  const turn = (session: string, t: Turn): void => {
    for (const send of t.writes ?? []) send(session);
    setState(session, 'running');
    append(session, 'turn.started', { provenance: t.provenance ?? [] });
    for (const n of t.notifies ?? []) append(session, 'notify', n);
    for (const text of t.replies ?? []) append(session, 'msg.assistant', { text });
    ends[t.end ?? 'idle'](session);
  };
  return { append, setState, op, self, from, held: { op: held.op, from: held.from }, turn, finish };
};

export const routerHarness = (chainGate = true): RouterHarness => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  seed(sessions);
  const stores = openManagerStores(db, { log, sessions });
  const emitted: FluxEvent[] = [];
  let id = 0;
  const newId = (): string => `e${String((id += 1))}`;
  const { inbox, reports } = stores;
  const marks = createRoutingMarks(db);
  const router = createRouter({ log, sessions, inbox, reports, marks, newId });
  const emit = (event: FluxEvent): void => {
    emitted.push(event);
    router.observe(event);
  };
  router.connect({ emit, chainGate });
  return {
    log,
    sessions,
    router,
    escalate: (manager, entry) => {
      inbox.escalate(manager, entry);
    },
    wake: (manager, ids) => {
      const payload = { entries: ids, superseded: [] };
      inbox.start(manager, ids, () => log.append(manager, { type: 'wake', payload }).seq);
    },
    emitted,
    ...driver({ log, sessions, stores, router, emit }),
    setDown: (session) => {
      db.prepare('UPDATE sessions SET down = 1 WHERE session = ?').run(session);
    },
    entries: (manager) => inbox.entries(manager, all),
    routed: (child) =>
      log
        .read(child, 0)
        .events.filter((e) => e.type === 'routed')
        .map((e) => e.payload),
  };
};
