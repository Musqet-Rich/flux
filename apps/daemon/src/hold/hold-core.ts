import type { PushMessage } from '../create-notifier.ts';
import type { SessionStore } from '../create-session-store.ts';
import type { RoutingMarks } from '../routing/create-routing-marks.ts';
import type { Draft } from '../routing/route-drafts.ts';
import { routingGate } from '../routing/routing-gate.ts';
import type { Hold, HoldStore } from './create-hold-store.ts';
import { holdScope } from './hold-scope.ts';
import type { HoldTurns } from './hold-turns.ts';

// The operator holds' state and clocks (ADR 0042 § 5), for create-holds.ts: each hold's one timer
// (a send's settle wait or lapse, or an interrupt's reminder), how a hold ends with its notes, and
// how holds are dropped, owing nothing: one at a time once it no longer stands, or all of them
// when routing goes off.

export interface Timer {
  cancel: () => void;
}

export interface HoldSinks {
  push: (message: PushMessage) => Promise<void>;
  // A hold started or ended: the tree rows' chips may have moved (§ 17).
  changed?: () => void;
  chainGate?: boolean;
}

export interface HoldsOptions {
  store: HoldStore;
  sessions: SessionStore;
  // § 13's relay marks, which let a relay past a hold its send started (hold-gate.ts).
  marks: Pick<RoutingMarks, 'relayOf'>;
  settings: { getRouting: () => boolean };
  // A hold ended (not dropped), with the notes it owes.
  ended: (session: string, notes: Draft[]) => void;
  now?: () => number;
  schedule?: (run: () => void, ms: number) => Timer;
}

export interface Core extends Required<Omit<HoldsOptions, 'store'>> {
  store: HoldStore;
  sinks: HoldSinks | null;
  turns: HoldTurns;
  timers: Map<string, Timer>;
}

const lapseMs = 120_000;
const reminderMs = 2 * 60 * 60 * 1000;

const gated = (c: Core): boolean => c.sinks !== null && routingGate.open(c.sinks);
const live = (c: Core): boolean => c.sinks !== null && routingGate.on(c.sinks, c.settings);

const changed = (c: Core): void => {
  c.sinks?.changed?.();
};

const cancel = (c: Core, session: string): void => {
  c.timers.get(session)?.cancel();
  c.timers.delete(session);
};

const later = (c: Core, session: string, at: number, run: () => void): void => {
  cancel(c, session);
  c.timers.set(session, c.schedule(run, at - c.now()));
};

// Silently: the hold goes, owing nothing.
const drop = (c: Core, session: string): void => {
  cancel(c, session);
  c.turns.settled(session);
  c.store.take(session);
};

// The session's hold if one stands; one that no longer does is dropped here.
const current = (c: Core, session: string): Hold | null => {
  if (!live(c)) return null;
  const hold = c.store.get(session);
  if (hold === null || holdScope.stands(c.sessions, session)) return hold;
  drop(c, session);
  changed(c);
  return null;
};

// `said`: the operator's message the notes carry, null for "released by operator", undefined for
// the hold's own last message (a send's hold lapsing).
const end = (c: Core, session: string, said?: string | null): void => {
  cancel(c, session);
  c.turns.settled(session);
  const taken = c.store.take(session);
  if (taken === null) return;
  changed(c);
  if (!live(c) || !holdScope.stands(c.sessions, session)) return;
  const words = said === undefined ? taken.hold.message : said;
  c.ended(session, holdScope.notes(holdScope.inboxes(c.sessions, session, taken.owed), words));
};

const remind = (c: Core, session: string): void => {
  const h = current(c, session);
  if (h === null) return;
  c.store.put({ ...h, reminded: true });
  const { title } = c.sessions.get(session);
  const summary = `${title} is still held after 2 hours; release it to let its managers back in`;
  void c.sinks?.push({ session, type: 'held', summary });
};

// The hold's clock: a send's lapse once set, or an interrupt's reminder not yet sent.
const arm = (c: Core, h: Hold): void => {
  cancel(c, h.session);
  if (h.kind === 'send' && h.endsAt !== null) {
    later(c, h.session, h.endsAt, () => {
      end(c, h.session);
    });
  }
  if (h.kind === 'interrupt' && !h.reminded) {
    later(c, h.session, h.startedAt + reminderMs, () => {
      remind(c, h.session);
    });
  }
};

// The operator's turn is over (or their write will start none): a send's hold lapses in 2 minutes.
const lapse = (c: Core, session: string): void => {
  c.turns.settled(session);
  const h = current(c, session);
  if (h?.kind !== 'send' || h.endsAt !== null) return;
  const next = { ...h, endsAt: c.now() + lapseMs };
  c.store.put(next);
  arm(c, next);
};

const dropAll = (c: Core): void => {
  const all = c.store.all();
  for (const h of all) drop(c, h.session);
  if (all.length > 0) changed(c);
};

// After a tree change: every hold that no longer stands goes.
const sweep = (c: Core): void => {
  if (!live(c)) return;
  const gone = c.store.all().filter((h) => !holdScope.stands(c.sessions, h.session));
  for (const h of gone) drop(c, h.session);
  if (gone.length > 0) changed(c);
};

// A start keeps the holds (§ 12), re-arming their clocks; a send's hold whose turn was running
// lapses 2 minutes from now, since no turn survives a start. With routing off they all go.
const resume = (c: Core): void => {
  if (!gated(c)) return;
  if (!live(c)) {
    dropAll(c);
    return;
  }
  sweep(c);
  for (const h of c.store.all()) {
    const next = h.kind === 'send' && h.endsAt === null ? { ...h, endsAt: c.now() + lapseMs } : h;
    if (next !== h) c.store.put(next);
    arm(c, next);
  }
};

export const holdCore: {
  gated: typeof gated;
  live: typeof live;
  changed: typeof changed;
  cancel: typeof cancel;
  later: typeof later;
  current: typeof current;
  end: typeof end;
  arm: typeof arm;
  lapse: typeof lapse;
  dropAll: typeof dropAll;
  sweep: typeof sweep;
  resume: typeof resume;
} = { gated, live, changed, cancel, later, current, end, arm, lapse, dropAll, sweep, resume };
