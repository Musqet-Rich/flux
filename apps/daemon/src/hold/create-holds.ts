import type { FluxEvent, KnownEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { PushMessage } from '../create-notifier.ts';
import type { SessionStore } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import type { RoutingMarks } from '../routing/create-routing-marks.ts';
import type { InboxEntry } from '../routing/inbox-entry.ts';
import type { Draft } from '../routing/route-drafts.ts';
import { routingGate } from '../routing/routing-gate.ts';
import type { Hold, HoldKind, HoldStore } from './create-hold-store.ts';
import { holdScope } from './hold-scope.ts';

// The operator hold (ADR 0042 § 5). It starts when the operator sends to, or interrupts, a session
// that is `chain` or has a live `chain` ancestor. A send's hold ends 2 minutes after the operator's
// turn there ends: the next turn to end that is not a nudge sequence's `{self}` turn, the one a
// folded write joined included. An interrupt's hold ends only when the operator sends to the
// session (it becomes a send's hold, keeping who it owes) or to its parent, or releases it, with
// one reminder push after 2 hours. While it lasts, any manager's send, close or answer is refused
// with `operator_active`, and the manager is owed a waking note at its end, as is the manager whose
// turn the interrupt stopped. On a manager it pauses deliveries, except § 13 relays past a send's
// hold, which also skip pacing (G28). A hold is dropped, owing nothing, when the session no longer
// qualifies or routing is off; with the chain gate closed none starts and every check is false.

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
  marks: Pick<RoutingMarks, 'relayOf'>;
  settings: { getRouting: () => boolean };
  // A hold ended (not dropped), with the notes it owes.
  ended: (session: string, notes: Draft[]) => void;
  now?: () => number;
  schedule?: (run: () => void, ms: number) => Timer;
}

export interface Holds {
  connect: (sinks: HoldSinks) => void;
  observe: (event: FluxEvent) => void;
  held: (session: string) => boolean;
  kind: (session: string) => HoldKind | null;
  sent: (session: string, text: string) => void;
  // The operator interrupted the session's running turn.
  interrupted: (session: string) => void;
  release: (session: string) => void;
  // Throws `operator_active` while the target is held, owing the manager a note.
  refuse: (manager: string, target: string) => void;
  // For delivery: whether the hold shuts a wake carrying `queued`, and whether those relay.
  gate: {
    shut: (manager: string, queued: readonly InboxEntry[]) => boolean;
    relays: (manager: string, queued: readonly InboxEntry[]) => boolean;
  };
}

const lapseMs = 120_000;
const reminderMs = 2 * 60 * 60 * 1000;

interface Core extends Required<Omit<HoldsOptions, 'store'>> {
  store: HoldStore;
  sinks: HoldSinks | null;
  // Each session's turn as the log tells it: open, and its provenance.
  turns: Map<string, { open: boolean; provenance: readonly string[] }>;
  timers: Map<string, Timer>;
}

const realSchedule = (run: () => void, ms: number): Timer => {
  const handle = setTimeout(run, Math.max(0, ms));
  handle.unref();
  return {
    cancel: () => {
      clearTimeout(handle);
    },
  };
};

const live = (c: Core): boolean => c.sinks !== null && routingGate.on(c.sinks, c.settings);

const changed = (c: Core): void => {
  c.sinks?.changed?.();
};

// The session's hold if one stands; one that no longer qualifies is dropped here.
const current = (c: Core, session: string): Hold | null => {
  if (!live(c)) return null;
  const hold = c.store.get(session);
  if (hold === null || holdScope.qualifies(c.sessions, session)) return hold;
  c.timers.get(session)?.cancel();
  c.store.take(session);
  changed(c);
  return null;
};

// `said`: the operator's message the notes carry, null for "released by operator", undefined for
// the hold's own last message (a send's hold lapsing). A timer that finds the hold gone does
// nothing.
const end = (c: Core, session: string, said?: string | null): void => {
  c.timers.get(session)?.cancel();
  c.timers.delete(session);
  const taken = c.store.take(session);
  if (taken === null) return;
  changed(c);
  if (!live(c) || !holdScope.qualifies(c.sessions, session)) return;
  const words = said === undefined ? taken.hold.message : said;
  c.ended(session, holdScope.notes(holdScope.inboxes(c.sessions, session, taken.owed), words));
};

// Armed only for an interrupt's hold not yet reminded, and cancelled by any change to it.
const remind = (c: Core, session: string): void => {
  const h = current(c, session);
  if (h === null) return;
  c.store.put({ ...h, reminded: true });
  const { title } = c.sessions.get(session);
  const summary = `${title} is still held after 2 hours; release it to let its managers back in`;
  void c.sinks?.push({ session, type: 'held', summary });
};

// The hold's one clock: a send's lapse, or an interrupt's reminder.
const arm = (c: Core, h: Hold): void => {
  c.timers.get(h.session)?.cancel();
  c.timers.delete(h.session);
  const at = h.kind === 'send' ? h.endsAt : h.reminded ? null : h.startedAt + reminderMs;
  if (at === null) return;
  const run = h.kind === 'send' ? end : remind;
  c.timers.set(
    h.session,
    c.schedule(() => {
      run(c, h.session);
    }, at - c.now()),
  );
};

// The operator's turn ended: a send's hold lapses in 2 minutes.
const turnEnded = (c: Core, session: string): void => {
  const h = current(c, session);
  if (h?.kind !== 'send' || h.endsAt !== null) return;
  const next = { ...h, endsAt: c.now() + lapseMs };
  c.store.put(next);
  arm(c, next);
};

const observe = (c: Core, event: KnownEvent): void => {
  const { session } = event;
  if (event.type === 'turn.started') {
    c.turns.set(session, { open: true, provenance: event.payload.provenance ?? [] });
  }
  const turn = c.turns.get(session);
  if (event.type === 'turn.ended' && turn?.open === true) {
    c.turns.set(session, { ...turn, open: false });
    if (turn.provenance.join() !== 'self') turnEnded(c, session);
  }
  // The process is gone, so no turn of the operator's will end there.
  if (event.type === 'session.state' && event.payload.state === 'ended') {
    c.turns.delete(session);
    turnEnded(c, session);
  }
};

const sent = (c: Core, session: string, text: string): void => {
  if (!live(c)) return;
  // The operator's message to a manager ends its children's interrupt holds.
  for (const h of c.store.all()) {
    const child = h.kind === 'interrupt' ? c.sessions.get(h.session) : null;
    if (child?.parent === session) end(c, h.session, text);
  }
  if (!holdScope.qualifies(c.sessions, session)) return;
  const before = c.store.get(session);
  const startedAt = before?.startedAt ?? c.now();
  c.store.put({ session, kind: 'send', startedAt, endsAt: null, message: text, reminded: false });
  c.timers.get(session)?.cancel();
  c.timers.delete(session);
  changed(c);
};

const interrupted = (c: Core, session: string): void => {
  if (!live(c) || !holdScope.qualifies(c.sessions, session)) return;
  const turn = c.turns.get(session);
  const sources = turn?.open === true ? turn.provenance : [];
  for (const s of sources) if (s.startsWith('manager:')) c.store.owe(session, s.slice(8));
  const message = c.store.get(session)?.message ?? null;
  const hold: Hold = {
    session,
    kind: 'interrupt',
    startedAt: c.now(),
    endsAt: null,
    message,
    reminded: false,
  };
  c.store.put(hold);
  arm(c, hold);
  changed(c);
};

// A restart keeps the holds (§ 12): their clocks are armed again, and a send's hold whose turn was
// running lapses 2 minutes from now, since no turn survives a start.
const resume = (c: Core): void => {
  if (!live(c)) return;
  for (const h of c.store.all()) {
    const next = h.kind === 'send' && h.endsAt === null ? { ...h, endsAt: c.now() + lapseMs } : h;
    if (next !== h) c.store.put(next);
    arm(c, next);
  }
};

const gate = (c: Core): Holds['gate'] => {
  const relays = (manager: string, queued: readonly InboxEntry[]): boolean =>
    live(c) && holdScope.relays(c.sessions, c.marks, manager, queued);
  return {
    shut: (manager, queued) => {
      const h = current(c, manager);
      return h !== null && (h.kind === 'interrupt' || !relays(manager, queued));
    },
    relays,
  };
};

export const createHolds = (options: HoldsOptions): Holds => {
  const c: Core = {
    ...options,
    now: options.now ?? Date.now,
    schedule: options.schedule ?? realSchedule,
    sinks: null,
    turns: new Map(),
    timers: new Map(),
  };
  return {
    connect: (sinks) => {
      c.sinks = sinks;
      resume(c);
    },
    observe: (event) => {
      if (live(c) && fluxEvent.isKnown(event)) observe(c, event);
    },
    held: (session) => current(c, session) !== null,
    kind: (session) => current(c, session)?.kind ?? null,
    sent: (session, text) => {
      sent(c, session, text);
    },
    interrupted: (session) => {
      interrupted(c, session);
    },
    release: (session) => {
      if (current(c, session) !== null) end(c, session, null);
    },
    refuse: (manager, target) => {
      if (current(c, target) === null) return;
      c.store.owe(target, manager);
      throw new DaemonError(
        'conflict',
        `operator_active: the operator is working with session ${target}; you will get a note when they are done`,
      );
    },
    gate: gate(c),
  };
};
