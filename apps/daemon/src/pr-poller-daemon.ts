import type { FluxEvent } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import type { EventLog } from './create-event-log.ts';
import type { GitService } from './create-git-service.ts';
import { createGitService } from './create-git-service.ts';
import type { PrWakes, PrWakesOptions } from './create-pr-wakes.ts';
import { createPrWakes } from './create-pr-wakes.ts';
import { emittingLog } from './emitting-log.ts';
import type { PrPoller, PrPollerOptions } from './pr-poller.ts';
import { prPoller } from './pr-poller.ts';
import type { PrWakeSend } from './pr-subscription.ts';
import { prSubscription } from './pr-subscription.ts';
import { prWakePin } from './pr-wake-pin.ts';
import { prWatchStore } from './pr-watch-store.ts';

// The daemon's GitHub-facing pair: the git service every git action uses, and the PR poller
// (ADR 0045) that asks GitHub through that service's `gh`, so both run under one environment.
// The poller's timer is a real one, unref'd so a poll waiting to run never holds the process
// open, and its `pr.changed` appends reach the devices once the composition root connects the
// emitter (the services open before the transport exists, as the context tracker's do). The
// background PR waits (ADR 0058, create-pr-wakes.ts) wait on that poller. The PR subscription's
// wakes (ADR 0063 § 7, pr-subscription.ts) go out through `connectWake`, connected once the
// supervisors exist; one logged before that is in the log and wakes no one.

export interface DaemonPrPoller extends PrPoller {
  connect: (emit: (event: FluxEvent) => void) => void;
  connectWake: (send: PrWakeSend) => void;
}

export interface GitHubServices {
  git: GitService;
  prPoller: DaemonPrPoller;
  prWakes: PrWakes;
}

// `env` is for tests, which put a fake `gh` first on PATH; the daemon runs under its own.
export const prPollerDaemon = (
  stores: {
    log: EventLog;
    sessions: PrPollerOptions['sessions'];
    db: DatabaseSync;
    prWakeStore: PrWakesOptions['store'];
  },
  env?: NodeJS.ProcessEnv,
): GitHubServices => {
  const git = createGitService(env === undefined ? {} : { env });
  let sink: ((event: FluxEvent) => void) | null = null;
  const waker = prSubscription.waker();
  const poller = prPoller({
    // The row is in the log once `append` returns; a listener that throws after it must not make
    // the poller think the row was refused, or it would append it again next poll.
    log: emittingLog(stores.log, (event) => {
      try {
        sink?.(event);
      } catch (error) {
        console.error(`flux daemon: PR poller: emitting ${event.type}: ${String(error)}`);
      }
    }),
    sessions: stores.sessions,
    store: prWatchStore(stores.db),
    graphql: (query) => git.graphql(query),
    pinned: prWakePin(stores.prWakeStore),
    told: waker.told,
    schedule: (run, ms) => {
      const timer = setTimeout(run, ms);
      timer.unref();
      return () => {
        clearTimeout(timer);
      };
    },
  });
  const connect = (emit: (event: FluxEvent) => void): void => {
    sink = emit;
  };
  const prs = { prPoller: poller, log: stores.log, booted: Date.now() };
  const prWakes = createPrWakes({ store: stores.prWakeStore, prs });
  return { git, prPoller: { ...poller, connect, connectWake: waker.connect }, prWakes };
};
