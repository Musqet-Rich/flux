import type { Ephemeral, FluxEvent } from '@flux/protocol';

import type { HostTransport } from './connect-relay.ts';
import type { UpdateService } from './handler-context.ts';
import type { SelfUpdate } from './self-update-marker.ts';
import { selfUpdateMarker } from './self-update-marker.ts';
import type { ApplyUpdateDeps } from './update/apply-update.ts';
import { applyUpdate } from './update/apply-update.ts';
import { checkUpdate } from './update/check-update.ts';
import type { Drain, DrainDeps } from './update/drain-sessions.ts';
import { drainSessions } from './update/drain-sessions.ts';
import type { SessionActivity } from './update/session-activity.ts';
import { sessionActivity } from './update/session-activity.ts';
import type { TellDeps } from './update/tell-updated.ts';
import { tellUpdated } from './update/tell-updated.ts';
import { version } from './version.ts';

// Builds the self-update service the `daemon.update` handler drives (ADR 0022). `transport` and
// `stop` are getters because both are created after this in the composition root; `apply` closes
// over them and only runs when an RPC arrives, by which point they exist. A dev build (null
// distDir) is refused in the handler and guarded again here, so nothing installs over a source
// checkout. The real fetch and process exit are wired here so `apply-update` stays testable.
//
// One update runs at a time (ADR 0048). Between its verify and its swap it waits for busy
// sessions (drain-sessions.ts), warning each with a write as the box. Another `daemon.update` for
// the same version changes nothing, unless it says `now`, which ends the wait (or skips it, if the
// update has not reached it yet); one for another version is refused with the version under way.
// `now` with no update running starts one that does not wait. The service reads every logged
// event and agent exit for the wait, and after a start a self-update made it tells each session
// the update stopped.

export interface UpdateServiceConfig {
  distDir?: string | null;
  releaseRepo?: string;
  // Where the self-update marker is left for the daemon this one restarts into (ADR 0042 § 20).
  dataDir?: string;
}

// Tests only: the wait's clock and cap, the release fetch and its trusted keys, and the exit.
export interface UpdateDeps {
  drain?: Pick<DrainDeps, 'now' | 'schedule' | 'capMs'>;
  fetch?: ApplyUpdateDeps['fetch'];
  keys?: string[];
  exit?: (code: number) => void;
}

export interface DaemonUpdate extends UpdateService {
  // The daemon is stopping, for an update or not: leaves the next start what it stops (ADR 0042 §
  // 12). A record that cannot be written is logged, and the stop goes on.
  recordStop: () => void;
  observe: SessionActivity['observe'];
  exited: SessionActivity['exited'];
  // After a start a self-update made: each session it stopped is told (ADR 0048); `told`, the
  // children the start told a manager of (ADR 0042 § 12).
  tell: (updated: SelfUpdate, told: TellDeps['told']) => Promise<void>;
}

// Writes `text` into the session as the box: a `self` write (ADR 0042 § 4), or an `update` one,
// whose turn is reported to the session's manager.
export type BoxWrite = (
  session: string,
  text: string,
  from?: 'other' | 'update',
) => Promise<unknown>;

interface Run {
  target: string;
  drain: Drain | null;
  // The wait, once over: it tells the sessions it warned if the swap then fails.
  drained: Drain | null;
  // The operator said now: the wait ends, or is skipped if not reached yet.
  hurried: boolean;
}

interface Parts {
  config: UpdateServiceConfig;
  activity: SessionActivity;
  write: BoxWrite;
  emit: (data: Ephemeral) => void;
  stop: () => Promise<void>;
  deps: UpdateDeps;
}

const realFetch = (url: string): Promise<Response> => globalThis.fetch(url);

const warn = (p: Parts, session: string, text: string): void => {
  void Promise.resolve()
    .then(() => p.write(session, text))
    .catch((error: unknown) => {
      console.error(`flux daemon: session ${session}: update note not sent: ${String(error)}`);
    });
};

const drainFor = (p: Parts, run: Run) => async (): Promise<void> => {
  if (run.hurried) return;
  const { target } = run;
  run.drain = drainSessions({
    ...p.deps.drain,
    activity: p.activity,
    versions: { from: version, to: target },
    warn: (session, text) => {
      warn(p, session, text);
    },
    progress: (busy, until) => {
      const at = until.toISOString();
      p.emit({ type: 'update.progress', phase: 'draining', target, busy, until: at });
    },
  });
  await run.drain.done;
  run.drained = run.drain;
  run.drain = null;
};

// The swap is done by the time the daemon stops: the next start is this update's, and the
// writes a nudge sequence holds are delivered after it rather than dropped. The marker names
// each session whose agent process it stops, for the next start to tell (ADR 0048). The swap is
// done, so a marker that cannot be written is logged and the stop goes ahead: the next start is
// the new version's either way, its sessions only untold.
const stopFor = (p: Parts, run: Run) => (): Promise<void> => {
  const { dataDir } = p.config;
  if (dataDir !== undefined) {
    const sessions = p.activity.stopping();
    try {
      selfUpdateMarker.write(dataDir, new Date(), { from: version, to: run.target, sessions });
    } catch (error) {
      console.error(`flux daemon: self-update marker not written: ${String(error)}`);
    }
  }
  return p.stop();
};

const start = (p: Parts, distDir: string, run: Run): Promise<void> => {
  const { releaseRepo: repo } = p.config;
  const { keys, fetch } = p.deps;
  return applyUpdate({
    target: run.target,
    fetch: fetch ?? realFetch,
    emit: p.emit,
    drain: drainFor(p, run),
    abandon: () => run.drained?.abandon(),
    stop: stopFor(p, run),
    exit: p.deps.exit ?? ((code) => process.exit(code)),
    distDir,
    ...(repo === undefined ? {} : { repo }),
    ...(keys === undefined ? {} : { keys }),
  });
};

const applier = (p: Parts, distDir: string | null): UpdateService['apply'] => {
  let current: Run | null = null;
  return (target, now = false) => {
    if (distDir === null) return null;
    if (current !== null) {
      if (current.target !== target) return current.target;
      if (now) {
        current.hurried = true;
        current.drain?.now();
      }
      return null;
    }
    const run: Run = { target, drain: null, drained: null, hurried: now };
    current = run;
    void start(p, distDir, run).finally(() => {
      current = null;
    });
    return null;
  };
};

// What the update writes into a session as the box, and reads back: whether a write sent to it
// still waits for a turn to take it.
export interface BoxSessions {
  write: BoxWrite;
  pending: (session: string) => boolean;
}

export const createUpdateService = (
  config: UpdateServiceConfig,
  transport: () => HostTransport,
  stop: () => Promise<void>,
  box: BoxSessions,
  deps: UpdateDeps = {},
): DaemonUpdate => {
  const distDir = config.distDir ?? null;
  const { write } = box;
  const activity = sessionActivity(Date.now, box.pending);
  const emit = (data: Ephemeral): void => void transport().broadcast({ kind: 'ephemeral', data });
  const parts: Parts = { config, activity, write, emit, stop, deps };
  // Discovery + verify-only dry-run over the real fetch and repo; production verifies against the
  // vendored trusted keys (no `keys` override). Never applies, never writes distDir.
  const check = (): ReturnType<UpdateService['check']> =>
    checkUpdate({
      current: version,
      distDir,
      fetch: realFetch,
      ...(config.releaseRepo === undefined ? {} : { repo: config.releaseRepo }),
    });
  return {
    currentVersion: version,
    distDir,
    apply: applier(parts, distDir),
    check,
    observe: (event: FluxEvent) => {
      activity.observe(event);
    },
    exited: activity.exited,
    recordStop: () => {
      if (config.dataDir === undefined) return;
      try {
        selfUpdateMarker.writeStop(config.dataDir, new Date(), activity.stopping());
      } catch (error) {
        console.error(`flux daemon: what this stop stopped was not recorded: ${String(error)}`);
      }
    },
    tell: (updated, told) => tellUpdated(updated, { version, send: write, told }),
  };
};
