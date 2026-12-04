import type { FluxEvent, SessionState } from '@flux/protocol';

import type { EventLog } from '../src/create-event-log.ts';
import { createEventLog } from '../src/create-event-log.ts';
import type { SessionStore } from '../src/create-session-store.ts';
import { createSessionStore } from '../src/create-session-store.ts';
import { openManagerStores } from '../src/open-manager-stores.ts';
import { openDatabase } from '../src/open-database.ts';
import type { Router } from '../src/routing/create-router.ts';
import { createRouter } from '../src/routing/create-router.ts';
import type { InboxEntry } from '../src/routing/inbox-entry.ts';

// The router (ADR 0042 § 5) over a real database, fed every event appended through `append`, its
// emits collected. Tree: field marshal `fm` > generals `g`, `g2`; `g` > captains `c`, `c2`; `f` is
// flat.
// Entry ids are `e1`, `e2`, … in order.

// `by`: the operator (the default, marked as the send path marks it), `self` (a nudge sequence's
// own row, unmarked), or a `chain` manager's id (its `report_sends` row recorded).
export interface Write {
  text: string;
  by?: string;
  report?: 'each' | 'batch';
}

// `end`: `idle` (`turn.ended` then idle), `crash` (`ended` with no `turn.ended`), `close` (a close's
// idle) or `open` (left running).
export interface Turn {
  provenance?: string[];
  writes?: Write[];
  notifies?: { level: 'info' | 'done' | 'blocked'; summary: string }[];
  reply?: string;
  end?: 'idle' | 'crash' | 'close' | 'open';
}

export interface RouterHarness {
  log: EventLog;
  sessions: SessionStore;
  router: Router;
  emitted: FluxEvent[];
  append: (session: string, type: string, payload: unknown) => FluxEvent;
  setState: (session: string, state: SessionState, reason?: string) => void;
  write: (session: string, w: Write) => void;
  turn: (session: string, t: Turn) => void;
  // `turn.ended`, then idle: the open turn ends.
  finish: (session: string) => void;
  // Marks a session `down` (§ 10).
  setDown: (session: string) => void;
  entries: (manager: string) => InboxEntry[];
  routed: (child: string) => unknown[];
}

const tree: [string, string | undefined, boolean][] = [
  ['fm', undefined, true],
  ['g', 'fm', true],
  ['g2', 'fm', true],
  ['c', 'g', false],
  ['c2', 'g', false],
  ['f', undefined, false],
];

const all = ['queued', 'in_flight', 'delivered', 'escalated', 'superseded', 'dropped'] as const;

const seed = (sessions: SessionStore): void => {
  for (const [session, parent, chain] of tree) {
    sessions.create({
      session,
      title: session,
      repo: '/r',
      worktree: `/w/${session}`,
      branch: 'b',
      base: 'HEAD',
      harness: 'claude',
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
  const write = (session: string, w: Write): void => {
    const { seq } = append(session, 'msg.user', { text: w.text });
    const marks: Record<string, () => void> = {
      operator: () => {
        router.operatorWrote(session, seq);
      },
      self: () => {},
    };
    const manager = (): void => {
      stores.reports.recordSend(session, seq, { manager: w.by ?? '', report: w.report ?? 'each' });
    };
    (marks[w.by ?? 'operator'] ?? manager)();
  };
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
    for (const w of t.writes ?? []) write(session, w);
    setState(session, 'running');
    append(session, 'turn.started', { provenance: t.provenance ?? [] });
    for (const n of t.notifies ?? []) append(session, 'notify', n);
    for (const text of t.reply === undefined ? [] : [t.reply]) {
      append(session, 'msg.assistant', { text });
    }
    ends[t.end ?? 'idle'](session);
  };
  return { append, setState, write, turn, finish };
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
  const router = createRouter({ log, sessions, inbox, reports, newId });
  const emit = (event: FluxEvent): void => {
    emitted.push(event);
    router.observe(event);
  };
  router.connect({ emit, chainGate });
  return {
    log,
    sessions,
    router,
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
