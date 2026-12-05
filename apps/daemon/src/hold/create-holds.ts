import type { FluxEvent, KnownEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import { DaemonError } from '../daemon-error.ts';
import type { HoldGate } from '../delivery/delivery-pace.ts';
import type { Hold, HoldKind } from './create-hold-store.ts';
import type { Core, HoldSinks, HoldsOptions, Timer } from './hold-core.ts';
import { holdCore } from './hold-core.ts';
import { holdGate } from './hold-gate.ts';
import { holdScope } from './hold-scope.ts';
import { holdTurns } from './hold-turns.ts';

export type { HoldSinks, HoldsOptions, Timer } from './hold-core.ts';

// The operator hold (ADR 0042 § 5). It starts when the operator sends to, or interrupts, a session
// that is `chain` or has a live `chain` ancestor. A send's hold lapses 2 minutes after the turn
// that took the operator's write ends (hold-turns.ts); a write no turn has taken by the end of the
// turn binder's settle window (folded into a running turn, or a slash command that starts none)
// lapses 2 minutes from then, unless a nudge sequence holds it for a later batch. An interrupt's
// hold ends only when the operator sends to the session (it becomes a send's hold, keeping who it
// owes) or to its parent, or releases it, with one reminder push after 2 hours. While it lasts a
// manager's send, close or answer is refused with `operator_active`, and the manager is owed a
// waking note at its end, as is any manager whose turn the interrupt stopped. On a manager it
// pauses deliveries, except § 13 relays past a send's hold (hold-gate.ts). A hold is dropped,
// owing nothing, once it no longer stands (hold-scope.ts) or routing goes off (hold-core.ts); with
// the chain gate closed none starts and every check is false.

export interface Holds {
  connect: (sinks: HoldSinks) => void;
  observe: (event: FluxEvent) => void;
  held: (session: string) => boolean;
  kind: (session: string) => HoldKind | null;
  // The operator's write at `seq`; `deferred` says whether a nudge sequence holds it now.
  sent: (session: string, text: string, seq: number, deferred: () => boolean) => void;
  // The operator interrupted the session's running turn.
  interrupted: (session: string) => void;
  release: (session: string) => void;
  // Throws `operator_active` while the target is held, owing the manager a note.
  refuse: (manager: string, target: string) => void;
  // The operator switched routing (§ 15): off drops every hold.
  switched: (on: boolean) => void;
  // For delivery (§ 7): what may go to the manager now, and which of it skips the spacing.
  pass: HoldGate;
  // The tree changed (a re-parent, `chain` set or cleared, an archive or unarchive).
  sweep: () => void;
  stop: () => void;
}

// The turn binder's settle window (30 seconds), with a margin.
const settleMs = 35_000;

const { live, changed, cancel, later, current, end, arm, lapse } = holdCore;

const realSchedule = (run: () => void, ms: number): Timer => {
  const handle = setTimeout(run, Math.max(0, ms));
  handle.unref();
  return {
    cancel: () => {
      clearTimeout(handle);
    },
  };
};

// The settle window: a write no turn has taken by its end (folded into the turn it rode on, or a
// slash command that starts none) lapses from then. One a nudge sequence holds is looked at again
// a window later, so a held batch that starts no turn still lapses.
const settle = (c: Core, session: string): void => {
  later(c, session, c.now() + settleMs, () => {
    if (c.turns.taken(session)) return;
    if (c.turns.deferred(session)) settle(c, session);
    else lapse(c, session);
  });
};

const observe = (c: Core, event: KnownEvent): void => {
  const what = c.turns.observe(event);
  if (what === null || !live(c)) return;
  if (what === 'settle') settle(c, event.session);
  else lapse(c, event.session);
};

const sent = (c: Core, session: string, text: string, seq: number, deferred: () => boolean) => {
  if (!live(c)) return;
  // The operator's message to a manager ends its children's interrupt holds.
  for (const h of c.store.all()) {
    const child = h.kind === 'interrupt' ? c.sessions.get(h.session) : null;
    if (child?.parent === session) end(c, h.session, text);
  }
  if (!holdScope.starts(c.sessions, session)) return;
  const startedAt = c.store.get(session)?.startedAt ?? c.now();
  c.store.put({ session, kind: 'send', startedAt, endsAt: null, message: text, reminded: false });
  cancel(c, session);
  if (!c.turns.await(session, seq, deferred)) settle(c, session);
  changed(c);
};

const interrupted = (c: Core, session: string): void => {
  if (!live(c) || !holdScope.starts(c.sessions, session)) return;
  for (const m of c.turns.managers(session)) c.store.owe(session, m);
  const message = c.store.get(session)?.message ?? null;
  const hold: Hold = {
    session,
    kind: 'interrupt',
    startedAt: c.now(),
    endsAt: null,
    message,
    reminded: false,
  };
  c.turns.settled(session);
  c.store.put(hold);
  arm(c, hold);
  changed(c);
};

// A plain manager has no inbox (only `chain` managers' entries are delivered), so it is not told.
const refuse = (c: Core, manager: string, target: string): void => {
  if (current(c, target) === null) return;
  c.store.owe(target, manager);
  const chain = c.sessions.get(manager).chain === true;
  const after = chain ? 'you will get a note when they are done' : 'try again once they are done';
  throw new DaemonError(
    'conflict',
    `operator_active: the operator is working with session ${target}; ${after}`,
  );
};

// The operator's release, a manager's refusal, and the daemon's switches.
const operatorCalls = (
  c: Core,
): Pick<Holds, 'release' | 'refuse' | 'switched' | 'sweep' | 'stop'> => ({
  release: (session) => {
    if (current(c, session) !== null) end(c, session, null);
  },
  refuse: (manager, target) => {
    refuse(c, manager, target);
  },
  switched: (on) => {
    if (!on && holdCore.gated(c)) holdCore.dropAll(c);
  },
  sweep: () => {
    holdCore.sweep(c);
  },
  stop: () => {
    for (const t of c.timers.values()) t.cancel();
    c.timers.clear();
  },
});

export const createHolds = (options: HoldsOptions): Holds => {
  const c: Core = {
    ...options,
    now: options.now ?? Date.now,
    schedule: options.schedule ?? realSchedule,
    sinks: null,
    turns: holdTurns(),
    timers: new Map(),
  };
  return {
    connect: (sinks) => {
      c.sinks = sinks;
      holdCore.resume(c);
    },
    // Turns are followed while the gate is open, routing off included, so an interrupt soon after
    // routing comes on still knows whose turn it stopped. A fault is logged, never thrown into the
    // emitter, so the router and the sinks after it still see the event.
    observe: (event) => {
      if (!holdCore.gated(c) || !fluxEvent.isKnown(event)) return;
      try {
        observe(c, event);
      } catch (error) {
        console.error(`flux daemon: session ${event.session}: hold failed: ${String(error)}`);
      }
    },
    held: (session) => current(c, session) !== null,
    kind: (session) => current(c, session)?.kind ?? null,
    sent: (session, text, seq, deferred) => {
      sent(c, session, text, seq, deferred);
    },
    interrupted: (session) => {
      interrupted(c, session);
    },
    pass: holdGate(c),
    ...operatorCalls(c),
  };
};
