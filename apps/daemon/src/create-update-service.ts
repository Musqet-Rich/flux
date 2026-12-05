import type { Ephemeral, FluxEvent } from '@flux/protocol';

import type { HostTransport } from './connect-relay.ts';
import type { UpdateService } from './handler-context.ts';
import type { SelfUpdate } from './self-update-marker.ts';
import { selfUpdateMarker } from './self-update-marker.ts';
import { applyUpdate } from './update/apply-update.ts';
import { checkUpdate } from './update/check-update.ts';
import type { Drain, DrainDeps } from './update/drain-sessions.ts';
import { drainSessions } from './update/drain-sessions.ts';
import type { SessionActivity } from './update/session-activity.ts';
import { sessionActivity } from './update/session-activity.ts';
import { tellUpdated } from './update/tell-updated.ts';
import { version } from './version.ts';

// Builds the self-update service the `daemon.update` handler drives (ADR 0022). `transport` and
// `stop` are getters because both are created after this in the composition root; `apply` closes
// over them and only runs when an RPC arrives, by which point they exist. A dev build (null
// distDir) is refused in the handler and guarded again here, so nothing installs over a source
// checkout. The real fetch and process exit are wired here so `apply-update` stays testable.
//
// One update runs at a time. Between its verify and its swap it waits for busy sessions (ADR
// 0048, drain-sessions.ts), warning each with a write as the box; a second `daemon.update` while
// it waits ends the wait when it says `now`, and is otherwise ignored, as is one during any other
// phase. The service reads every logged event and agent exit for that, and after a start a
// self-update made it tells each session the update stopped.

export interface UpdateServiceConfig {
  distDir?: string | null;
  releaseRepo?: string;
  // Where the self-update marker is left for the daemon this one restarts into (ADR 0042 § 20).
  dataDir?: string;
}

export interface DaemonUpdate extends UpdateService {
  observe: SessionActivity['observe'];
  exited: SessionActivity['exited'];
  // After a start a self-update made: each session it stopped is told (ADR 0048).
  tell: (updated: SelfUpdate) => Promise<void>;
}

// Writes `text` into the session as the box (a `self` write, ADR 0042 § 4).
export type BoxWrite = (session: string, text: string) => Promise<unknown>;

interface Run {
  target: string;
  drain: Drain | null;
  warned: string[];
}

interface Parts {
  config: UpdateServiceConfig;
  activity: SessionActivity;
  write: BoxWrite;
  emit: (data: Ephemeral) => void;
  stop: () => Promise<void>;
  drain: Pick<DrainDeps, 'now' | 'schedule' | 'capMs'>;
}

const realFetch = (url: string): Promise<Response> => globalThis.fetch(url);

const warn = (p: Parts, session: string, text: string): void => {
  void Promise.resolve()
    .then(() => p.write(session, text))
    .catch((error: unknown) => {
      console.error(`flux daemon: session ${session}: update warning not sent: ${String(error)}`);
    });
};

const drainFor = (p: Parts, run: Run) => async (): Promise<void> => {
  const { target } = run;
  run.drain = drainSessions({
    ...p.drain,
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
  run.warned = await run.drain.done;
  run.drain = null;
};

// The swap is done by the time the daemon stops: the next start is this update's, and the
// writes a nudge sequence holds are delivered after it rather than dropped. The marker names
// the sessions it stops, for the next start to tell (ADR 0048).
const stopFor = (p: Parts, run: Run) => (): Promise<void> => {
  const { dataDir } = p.config;
  if (dataDir !== undefined) {
    const sessions = p.activity.stopping(run.warned);
    selfUpdateMarker.write(dataDir, new Date(), { from: version, to: run.target, sessions });
  }
  return p.stop();
};

const applier = (p: Parts, distDir: string | null): UpdateService['apply'] => {
  let current: Run | null = null;
  return (target, now = false) => {
    if (distDir === null) return;
    if (current !== null) {
      if (now) current.drain?.now();
      return;
    }
    const run: Run = { target, drain: null, warned: [] };
    current = run;
    const repo = p.config.releaseRepo;
    void applyUpdate({
      target,
      fetch: realFetch,
      emit: p.emit,
      drain: drainFor(p, run),
      stop: stopFor(p, run),
      exit: (code) => process.exit(code),
      distDir,
      ...(repo === undefined ? {} : { repo }),
    }).finally(() => {
      current = null;
    });
  };
};

export const createUpdateService = (
  config: UpdateServiceConfig,
  transport: () => HostTransport,
  stop: () => Promise<void>,
  write: BoxWrite,
  drain: Parts['drain'] = {},
): DaemonUpdate => {
  const distDir = config.distDir ?? null;
  const activity = sessionActivity();
  const emit = (data: Ephemeral): void => void transport().broadcast({ kind: 'ephemeral', data });
  const parts: Parts = { config, activity, write, emit, stop, drain };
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
    tell: (updated) => tellUpdated(updated, { version, send: write }),
  };
};
