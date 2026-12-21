import type { FluxEvent } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import type { EventLog } from './create-event-log.ts';
import type { GitService } from './create-git-service.ts';
import { createGitService } from './create-git-service.ts';
import { emittingLog } from './emitting-log.ts';
import type { PrPoller, PrPollerOptions } from './pr-poller.ts';
import { prPoller } from './pr-poller.ts';
import type { PrWakeSend } from './pr-subscription.ts';
import { prSubscription } from './pr-subscription.ts';
import { prWakeUpgrade } from './pr-wake-upgrade.ts';
import { prWatchChanges } from './pr-watch-changes.ts';
import { prWatchStore } from './pr-watch-store.ts';

// The daemon's GitHub-facing pair: the git service every git action uses, and the PR poller (ADR
// 0045) that asks GitHub through that service's `gh`, so both run under one environment. The
// poller's timer is a real one, unref'd so a poll waiting to run never holds the process open, and
// its `pr.changed` appends reach the devices once the composition root connects the emitter (the
// services open before the transport exists, as the context tracker's do). Its first start keeps an
// older daemon's background PR waits as subscriptions (pr-wake-upgrade.ts). The PR subscription's
// wakes (ADR 0063 § 7, pr-subscription.ts) go out through `connectWake`, connected once the
// supervisors exist; one logged before that is in the log and wakes no one. A subscription made or
// ended moves the tree rows' chip (pr-watch-changes.ts).

export interface DaemonPrPoller extends PrPoller {
  connect: (emit: (event: FluxEvent) => void) => void;
  connectWake: (send: PrWakeSend) => void;
}

export interface GitHubServices {
  git: GitService;
  prPoller: DaemonPrPoller;
}

// `env` is for tests, which put a fake `gh` first on PATH; the daemon runs under its own.
export const prPollerDaemon = (
  stores: {
    log: EventLog;
    sessions: PrPollerOptions['sessions'];
    db: DatabaseSync;
    attention?: { treeChanged: () => void };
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
    store: prWatchChanges.wrap(prWatchStore(stores.db), () => stores.attention?.treeChanged()),
    graphql: (query) => git.graphql(query),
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
  const start = (): void => {
    poller.start();
    prWakeUpgrade.run(stores.db, poller.watch);
  };
  return {
    git,
    prPoller: { ...poller, start, connect, connectWake: waker.connect },
  };
};
