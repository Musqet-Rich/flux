import type { Ephemeral, ProcessEntry } from '@flux/protocol';

import { DaemonError } from '../daemon-error.ts';
import type { PsRow, PsSample } from './ps-table.ts';
import { psTable } from './ps-table.ts';
import { selectMembers } from './select-members.ts';

// The process registry (ADR 0063 § 14): what each session's agent started, sampled from the
// process table while sessions run and kept between samples, so a member outlives its agent's
// exit (opencode's agent exits at each turn end, ADR 0027). A member is named by its pid and start
// time and goes once no process in a sample has both, so a reused pid is never taken for it.
// Only an archive or a delete (`stopSession`) and `process.stop` signal a member: SIGTERM, then
// SIGKILL after the grace to each still running with the same start time.

export interface ProcessRegistryDeps {
  sample: () => Promise<PsSample>;
  // The process table without environments, for the checks before each signal.
  listing: () => Promise<PsRow[]>;
  // The live sessions, which alone may own a process.
  sessions: () => string[];
  daemonPid: number;
  fluxEntry: string;
  graceMs: number;
  kill?: (pid: number, signal: 'SIGTERM' | 'SIGKILL') => void;
  wait?: (ms: number) => Promise<void>;
  // What runs the periodic sample; absent, `setInterval` every `sampleMs`.
  every?: (tick: () => void) => () => void;
  sampleMs?: number;
}

export interface ProcessRegistry {
  // `emitEphemeral` sends each changed list; `active` says whether any session runs now, so an
  // idle box reads no process table.
  connect: (sinks: { emitEphemeral: (data: Ephemeral) => void; active: () => boolean }) => void;
  start: () => void;
  stop: () => void;
  // Samples now; overlapping calls share one sample.
  refresh: () => Promise<void>;
  list: (session: string) => Promise<ProcessEntry[]>;
  // `not_found` for a pid not recorded under the session.
  stopOne: (session: string, pid: number) => Promise<void>;
  // Stops every member of the session and forgets it; for an archive or a delete.
  stopSession: (session: string) => Promise<void>;
}

const key = (row: Pick<PsRow, 'pid' | 'lstart'>): string => `${row.pid} ${row.lstart}`;

const entry = (row: PsRow): ProcessEntry => ({
  pid: row.pid,
  command: row.command,
  started: psTable.startedAt(row.lstart),
});

const realKill = (pid: number, signal: 'SIGTERM' | 'SIGKILL'): void => {
  try {
    process.kill(pid, signal);
  } catch {
    // Gone already, the outcome wanted.
  }
};

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const interval =
  (ms: number) =>
  (tick: () => void): (() => void) => {
    const timer = setInterval(tick, ms);
    timer.unref();
    return () => {
      clearInterval(timer);
    };
  };

// Oldest first; the same start second falls back to pid order.
const ordered = (rows: Iterable<PsRow>): PsRow[] =>
  [...rows].toSorted(
    (a, b) =>
      psTable.startedAt(a.lstart).localeCompare(psTable.startedAt(b.lstart)) || a.pid - b.pid,
  );

interface State {
  members: Map<string, Map<string, PsRow>>;
  sinks: Parameters<ProcessRegistry['connect']>[0] | null;
  running: Promise<void> | null;
  // Sessions an archive is stopping: a sample taken during the grace must not record again what
  // is being killed.
  stopping: Set<string>;
  stopTimer: (() => void) | null;
}

const rowsOf = (state: State, session: string): PsRow[] =>
  ordered(state.members.get(session)?.values() ?? []);

const snapshot = (state: State, session: string): string =>
  [...(state.members.get(session)?.keys() ?? [])].toSorted().join('\n');

const emit = (state: State, session: string): void => {
  const processes = rowsOf(state, session).map((r) => entry(r));
  state.sinks?.emitEphemeral({ type: 'process', session, processes });
};

// Each session keeps the members whose pid and start time still live and gains those found; a
// session no longer live keeps none. A changed list is sent.
const merge = (deps: ProcessRegistryDeps, state: State, sample: PsSample): void => {
  const live = new Set(deps.sessions());
  const alive = new Set(sample.rows.map((r) => key(r)));
  const { daemonPid, fluxEntry } = deps;
  const found = selectMembers({ sample, sessions: live, daemonPid, fluxEntry });
  for (const session of new Set([...state.members.keys(), ...found.keys()])) {
    if (state.stopping.has(session)) continue;
    const before = snapshot(state, session);
    const kept = new Map<string, PsRow>();
    if (live.has(session)) {
      for (const [k, row] of state.members.get(session) ?? []) if (alive.has(k)) kept.set(k, row);
      for (const row of found.get(session) ?? []) kept.set(key(row), row);
    }
    if (kept.size === 0) state.members.delete(session);
    else state.members.set(session, kept);
    if (snapshot(state, session) !== before) emit(state, session);
  }
};

const refresh = (deps: ProcessRegistryDeps, state: State): Promise<void> => {
  const run = async (): Promise<void> => {
    try {
      // Through a promise, so a sample that throws at once still rejects after `running` is set.
      merge(deps, state, await Promise.resolve().then(() => deps.sample()));
    } finally {
      state.running = null;
    }
  };
  state.running ??= run();
  return state.running;
};

// A sample begun after this call: one already under way may predate what it must see.
const fresh = async (deps: ProcessRegistryDeps, state: State): Promise<void> => {
  await state.running?.catch(() => {});
  await refresh(deps, state);
};

// SIGTERM to each row still running with its start time, then SIGKILL after the grace to each
// that still is.
const signal = async (deps: ProcessRegistryDeps, rows: PsRow[]): Promise<void> => {
  const kill = deps.kill ?? realKill;
  const still = async (): Promise<PsRow[]> => {
    const now = new Set((await deps.listing()).map((r) => key(r)));
    return rows.filter((r) => now.has(key(r)));
  };
  const first = await still();
  if (first.length === 0) return;
  for (const row of first) kill(row.pid, 'SIGTERM');
  await (deps.wait ?? sleep)(deps.graceMs);
  for (const row of await still()) kill(row.pid, 'SIGKILL');
};

const tick = (deps: ProcessRegistryDeps, state: State): void => {
  if (state.sinks?.active() !== true && state.members.size === 0) return;
  refresh(deps, state).catch((error: unknown) => {
    console.error(`flux daemon: process sample failed: ${String(error)}`);
  });
};

const stopOne = async (
  deps: ProcessRegistryDeps,
  state: State,
  session: string,
  pid: number,
): Promise<void> => {
  const row = rowsOf(state, session).find((r) => r.pid === pid);
  if (row === undefined) {
    throw new DaemonError('not_found', `no process ${pid} is recorded for session ${session}`);
  }
  await signal(deps, [row]);
  await refresh(deps, state);
};

export const createProcessRegistry = (deps: ProcessRegistryDeps): ProcessRegistry => {
  const state: State = {
    members: new Map(),
    sinks: null,
    running: null,
    stopTimer: null,
    stopping: new Set(),
  };
  return {
    connect: (next) => {
      state.sinks = next;
    },
    start: () => {
      state.stopTimer ??= (deps.every ?? interval(deps.sampleMs ?? 5000))(() => {
        tick(deps, state);
      });
    },
    stop: () => {
      state.stopTimer?.();
      state.stopTimer = null;
    },
    refresh: () => refresh(deps, state),
    list: async (session) => {
      await refresh(deps, state);
      return rowsOf(state, session).map((r) => entry(r));
    },
    stopOne: (session, pid) => stopOne(deps, state, session, pid),
    stopSession: async (session) => {
      // A fresh sample first, so what the agent started since the last one goes too.
      await fresh(deps, state);
      state.stopping.add(session);
      try {
        await signal(deps, rowsOf(state, session));
        await state.running?.catch(() => {});
      } finally {
        state.stopping.delete(session);
      }
      if (state.members.delete(session)) emit(state, session);
    },
  };
};
