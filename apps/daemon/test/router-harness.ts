import type { FluxEvent, SessionState } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { EventLog } from '../src/create-event-log.ts';
import { createEventLog } from '../src/create-event-log.ts';
import type { SessionStore } from '../src/create-session-store.ts';
import { createSessionStore } from '../src/create-session-store.ts';
import type { SettingsStore } from '../src/create-settings-store.ts';
import { createSettingsStore } from '../src/create-settings-store.ts';
import { openManagerStores } from '../src/open-manager-stores.ts';
import { openDatabase } from '../src/open-database.ts';
import type { Router, RouterOptions } from '../src/routing/create-router.ts';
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

// A push § 15 sent to the phone (create-notifier.ts `PushMessage`).
export interface Pushed {
  session: string;
  type: string;
  summary: string;
}

export interface RouterHarness {
  log: EventLog;
  sessions: SessionStore;
  router: Router;
  inbox: ReturnType<typeof openManagerStores>['inbox'];
  reports: ReturnType<typeof openManagerStores>['reports'];
  // Subscribes `session` to PR o/r#`number` (a `pr_watch` row, ADR 0063 § 7), or ends it, as the
  // daemon's own router (`own`) reads them.
  subscribe: (session: string, number: number) => void;
  unsubscribe: (session: string, number: number) => void;
  settings: SettingsStore;
  emitted: FluxEvent[];
  // What § 15 sent to the phone.
  pushes: Pushed[];
  // The phone rule's verdict on each event, judged before the router reads it, as the notifier
  // judges (create-daemon.ts `emitter`).
  verdicts: { session: string; type: string; verdict: ReturnType<Router['judge']> }[];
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
  // Each row names its sender (`msg.user.from`), as the supervisor logs it.
  const logged = (session: string, text: string, by: string): number =>
    append(session, 'msg.user', { ...row(text), from: by }).seq;
  const op = (text: string): Send =>
    Object.assign(
      (session: string) => {
        const seq = logged(session, text, 'operator');
        router.operatorWrote(session, seq);
        return seq;
      },
      { from: 'operator' as const },
    );
  const self = (text: string): Send =>
    Object.assign((session: string) => logged(session, text, 'self'), { from: 'other' as const });
  const from = (manager: string, text: string, report: 'each' | 'batch' = 'each'): Send =>
    Object.assign(
      (session: string) => {
        const seq = logged(session, text, `manager:${manager}`);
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

// Each event is collected, judged by the phone rule, then read by the router, in the daemon's
// emitter's order (create-daemon.ts).
const observer =
  (router: Router, emitted: FluxEvent[], verdicts: RouterHarness['verdicts']) =>
  (event: FluxEvent): void => {
    emitted.push(event);
    if (fluxEvent.isKnown(event)) {
      verdicts.push({ session: event.session, type: event.type, verdict: router.judge(event) });
    }
    router.observe(event);
  };

// The inbox moves a test makes by hand: an escalation, and a wake as delivery starts one.
const inboxMoves = (
  inbox: RouterHarness['inbox'],
  log: EventLog,
): Pick<RouterHarness, 'escalate' | 'wake'> => ({
  escalate: (manager, entry) => {
    inbox.escalate(manager, entry);
  },
  wake: (manager, ids) => {
    const payload = { entries: ids, superseded: [] };
    inbox.start(manager, ids, () => log.append(manager, { type: 'wake', payload }).seq);
  },
});

// `quiet`: § 4's hold and § 22's clock and timers, when a test drives them; § 10's push fold; the
// sessions waiting on a PR (ADR 0058 § 5).
type QuietOptions = Pick<RouterOptions, 'held' | 'now' | 'schedule' | 'fold' | 'waiting'>;

// The daemon's router (`own`), or one built over the stores' inbox and reports, with its own
// marks and ids.
const routerOf = (
  db: Parameters<typeof openManagerStores>[0],
  w: Pick<Wiring, 'log' | 'sessions' | 'stores'> & { settings: SettingsStore },
  quiet: QuietOptions,
  own: boolean,
): Router => {
  // The daemon's router runs its own clock, timers and waits: a test's would be ignored.
  if (own && Object.keys(quiet).length > 0) throw new TypeError('`own` takes no quiet options');
  if (own) return w.stores.router;
  let id = 0;
  const newId = (): string => `e${String((id += 1))}`;
  const { inbox, reports } = w.stores;
  const marks = createRoutingMarks(db);
  const { log, sessions, settings } = w;
  return createRouter({ log, sessions, settings, inbox, reports, marks, newId, ...quiet });
};

// The rules here predate ADR 0060's progress defaults, so progress pushes are on.
const progressOn = (db: ReturnType<typeof openDatabase>): SettingsStore => {
  const settings = createSettingsStore({ db, reposDir: '/r' });
  settings.set({ notifyOnIdle: true, notifyOnDone: true });
  return settings;
};

// Subscriptions as `pr_watch` rows: only their being there is read.
const subscriptions = (
  db: ReturnType<typeof openDatabase>,
): Pick<RouterHarness, 'subscribe' | 'unsubscribe'> => ({
  subscribe: (session, number) => {
    db.prepare(
      "INSERT INTO pr_watch (session, pr, repo, number, baseline) VALUES (?, ?, 'o/r', ?, '{}')",
    ).run(session, `o/r#${number}`, number);
  },
  unsubscribe: (session, number) => {
    db.prepare('DELETE FROM pr_watch WHERE session = ? AND number = ?').run(session, number);
  },
});

// `own`: the router openManagerStores wires, as the daemon runs it, rather than one built here.
export const routerHarness = (
  chainGate = true,
  quiet: QuietOptions = {},
  own = false,
): RouterHarness => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  // A second per row written, so sessions are created in seed order (§ 15 moves them by it).
  const clock = { t: 0 };
  const now = (): Date => new Date(Date.UTC(2026, 11, 4, 9) + (clock.t += 1000));
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq, now });
  seed(sessions);
  const settings = progressOn(db);
  const stores = openManagerStores(db, { log, sessions, settings });
  const emitted: FluxEvent[] = [];
  const { inbox, reports } = stores;
  const router = routerOf(db, { log, sessions, settings, stores }, quiet, own);
  const pushes: Pushed[] = [];
  const verdicts: RouterHarness['verdicts'] = [];
  const emit = observer(router, emitted, verdicts);
  const push = (message: Pushed): Promise<void> => {
    pushes.push(message);
    return Promise.resolve();
  };
  router.connect({ emit, push, chainGate });
  return {
    log,
    sessions,
    router,
    verdicts,
    inbox,
    reports,
    ...subscriptions(db),
    settings,
    pushes,
    ...inboxMoves(inbox, log),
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
