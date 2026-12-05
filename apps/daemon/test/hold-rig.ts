import type { FluxEvent } from '@flux/protocol';

import type { EventLog } from '../src/create-event-log.ts';
import { createEventLog } from '../src/create-event-log.ts';
import { createSessionStore } from '../src/create-session-store.ts';
import { createHoldStore } from '../src/hold/create-hold-store.ts';
import type { Holds } from '../src/hold/create-holds.ts';
import { createHolds } from '../src/hold/create-holds.ts';
import { openDatabase } from '../src/open-database.ts';
import { createRoutingMarks } from '../src/routing/create-routing-marks.ts';
import type { Draft } from '../src/routing/route-drafts.ts';

// The operator holds (ADR 0042 § 5) over a real database, with a clock and timers the test moves.
// Tree: field marshal `fm` > general `g` > captains `c`, `c2`; `f` is flat. What a hold's end
// writes (`ended`) and its pushes are collected.

interface Timer {
  at: number;
  run: () => void;
  live: boolean;
}

const tree: [string, string | undefined, boolean][] = [
  ['fm', undefined, true],
  ['g', 'fm', true],
  ['c', 'g', false],
  ['c2', 'g', false],
  ['f', undefined, false],
];

const minute = 60_000;

const clock = (t0: number) => {
  const c = { t: t0, timers: [] as Timer[] };
  const schedule = (run: () => void, ms: number) => {
    const timer = { at: c.t + ms, run, live: true };
    c.timers.push(timer);
    return {
      cancel: () => {
        timer.live = false;
      },
    };
  };
  // Runs every timer due by the jump's end in due order, the clock at each one's due time, those
  // a timer schedules on the way included.
  const next = (end: number): Timer | null => {
    const due = c.timers.filter((x) => x.live && x.at <= end).toSorted((a, b) => a.at - b.at);
    return due[0] ?? null;
  };
  const advance = (ms: number): void => {
    const end = c.t + ms;
    for (let x = next(end); x !== null; x = next(end)) {
      c.t = Math.max(c.t, x.at);
      x.live = false;
      x.run();
    }
    c.t = end;
  };
  return { c, schedule, advance };
};

const stores = () => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  for (const [session, parent, chain] of tree) {
    sessions.create({
      session,
      title: session.toUpperCase(),
      repo: '/r',
      worktree: `/w/${session}`,
      branch: 'b',
      base: 'HEAD',
      harness: 'claude',
      ...(parent === undefined ? {} : { parent }),
      ...(chain ? { manager: true, chain: true } : {}),
    });
  }
  return { db, log, sessions };
};

// The operator's write, logged as `agent.send` logs it (`deferred` while a nudge sequence holds
// it, as `supervisor.holds` would answer); routing switched, as `settings.set` does; a manager's refusal, as its message, or null when
// it went through.
const calls = (holds: Holds, log: EventLog, routing: { on: boolean }) => ({
  send: (session: string, text: string, deferred?: { on: boolean }): number => {
    const { seq } = log.append(session, { type: 'msg.user', payload: { text } });
    holds.sent(session, text, seq, () => deferred?.on === true);
    return seq;
  },
  switched: (value: boolean): void => {
    routing.on = value;
    holds.switched(value);
  },
  refused: (manager: string, target: string): string | null => {
    try {
      holds.refuse(manager, target);
      return null;
    } catch (error) {
      return String(error);
    }
  },
});

// `t0`: where the clock starts, so a second rig over the same stores is a restart, `routing`
// whether the operator has routing on when it starts.
const create = (chainGate = true, base = stores(), t0 = 0, on = true) => {
  const { db, log, sessions } = base;
  const time = clock(t0);
  const routing = { on };
  const ended: { session: string; notes: Draft[] }[] = [];
  const pushes: { session: string; type: string; summary: string }[] = [];
  const open = (): Holds => {
    const holds = createHolds({
      store: createHoldStore(db),
      sessions,
      marks: createRoutingMarks(db),
      settings: { getRouting: () => routing.on },
      ended: (session, notes) => {
        ended.push({ session, notes });
      },
      now: () => time.c.t,
      schedule: time.schedule,
    });
    holds.connect({
      push: (m) => {
        pushes.push(m);
        return Promise.resolve();
      },
      chainGate,
    });
    return holds;
  };
  const holds = open();
  const emit = (session: string, type: string, payload: unknown): void => {
    const event: FluxEvent = log.append(session, { type, payload } as never);
    holds.observe(event);
  };
  const turn = (session: string, provenance: string[]): void => {
    emit(session, 'turn.started', { provenance });
    emit(session, 'turn.ended', {});
  };
  return {
    ...base,
    ...time,
    holds,
    routing,
    ended,
    pushes,
    emit,
    turn,
    ...calls(holds, log, routing),
  };
};

export const holdRig: { create: typeof create; stores: typeof stores; minute: number } = {
  create,
  stores,
  minute,
};
