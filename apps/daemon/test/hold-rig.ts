import type { FluxEvent } from '@flux/protocol';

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
  const advance = (ms: number): void => {
    c.t += ms;
    const due = c.timers.filter((x) => x.live && x.at <= c.t);
    for (const x of due) x.live = false;
    for (const x of due) x.run();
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

// `t0`: where the clock starts, so a second rig over the same stores is a restart.
const create = (chainGate = true, base = stores(), t0 = 0) => {
  const { db, log, sessions } = base;
  const time = clock(t0);
  const routing = { on: true };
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
  // The manager's refusal, as its message, or null when it went through.
  const refused = (manager: string, target: string): string | null => {
    try {
      holds.refuse(manager, target);
      return null;
    } catch (error) {
      return String(error);
    }
  };
  return { ...base, ...time, holds, routing, ended, pushes, emit, turn, refused };
};

export const holdRig: { create: typeof create; stores: typeof stores; minute: number } = {
  create,
  stores,
  minute,
};
