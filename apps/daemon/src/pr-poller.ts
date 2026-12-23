import type { FluxEvent, PrChanged } from '@flux/protocol';

import type { EventLog } from './create-event-log.ts';
import type { SessionStore } from './create-session-store.ts';
import { DaemonError } from './daemon-error.ts';
import type { PrCache } from './pr-cache.ts';
import { prCache } from './pr-cache.ts';
import type { PrPollerFetch, PrPollerFetchOptions } from './pr-poller-fetch.ts';
import { prPollerFetch } from './pr-poller-fetch.ts';
import type { PrKnown } from './pr-known.ts';
import { prKnown } from './pr-known.ts';
import type { PrRef } from './pr-poller-ref.ts';
import { prPollerSeed } from './pr-poller-seed.ts';
import type { PrWatchStore } from './pr-watch-store.ts';

// The daemon's one GitHub poller (ADR 0045), so sessions stop polling `gh` themselves. It watches
// only the PRs sessions own: those a session published (`pr.published`, read back from the logs on
// start) and those an agent asks about through the Flux PR tools (pr-control.ts). Every minute it asks GitHub about all of them in as
// few GraphQL queries as the size cap allows, and appends `pr.changed` to each owning session's
// log for what changed. With nothing to watch it makes no call at all.

export interface PrPollerOptions {
  // Appends here must reach the devices too (emitting-log.ts).
  log: Pick<EventLog, 'append' | 'prHistory'>;
  sessions: Pick<SessionStore, 'get'>;
  // The watch list and baselines across a restart (pr-watch-store.ts).
  store: PrWatchStore;
  // Runs one GraphQL document through `gh api graphql` and returns the response body.
  graphql: (query: string) => Promise<string>;
  // Runs `run` once after `ms`; returns a cancel. Tests pass a recorder and call `tick` instead.
  schedule: (run: () => void, ms: number) => () => void;
  now?: () => Date;
  intervalMs?: number;
  // What a poll logged to one owner about one PR, for the PR subscription (ADR 0063 § 7,
  // pr-subscription.ts). Not called once the poller has halted; a throw is logged and ignored.
  told?: (session: string, changes: PrChanged[]) => void;
}

export interface PrPoller {
  // Reads the watch list back (from the logs on the box's first start, else from `pr_watch`) and
  // schedules the first tick.
  start: () => void;
  // Ends the polls: a poll in flight logs nothing more. A published PR is still watched, so one an
  // agent publishes while the daemon winds down is not lost; `stop` ends that too.
  halt: () => void;
  // Halts, then writes nothing more: the database is about to close.
  stop: () => void;
  // Every logged event passes through here; a `pr.published` adds its PR to the watch list.
  observe: (event: FluxEvent) => void;
  // A session asked about a PR (the Flux PR tools): it owns it from now, or asked again. Past
  // `maxAskedPerSession` the PR it asked about least lately is let go of.
  watch: (session: string, ref: PrRef) => void;
  // One poll: prune ended sessions, fetch, log changes, schedule the next. A call while one is in
  // flight joins it; after `stop` it does nothing.
  tick: () => Promise<void>;
  // Reads just these PRs from GitHub now, watched or not, for a caller that cannot act on a read up
  // to a poll old (a fresh send, manager/unfinished-work.ts). Never beside a poll: the later answer
  // is the one applied last. What it finds is logged and told as a poll's is, but for `held`, whose
  // news waits for the caller to `wake` it. Rejects when GitHub fails, that news told first.
  refresh: PrPollerFetch['refresh'];
  // Logs what GitHub last said of a session's PRs without telling it, for a fresh send that revives
  // its Builder: the PRs it is watched for again would wake it over their old merges. Returns what
  // tells it after all.
  settle: PrPollerFetch['settle'];
  // Resolves true when the next poll ends, fetched or failed, and false once the poller has
  // halted (at once after): the Flux PR tools wait on it to read `known` again.
  // A caller whose `signal` aborts is dropped from the list, its promise left unsettled.
  polled: (signal?: AbortSignal) => Promise<boolean>;
  // The last state GitHub gave for a PR, kept after it leaves the list (pr-known.ts).
  known: PrKnown['get'];
  cache: Pick<PrCache, 'refs' | 'state' | 'owners' | 'asked'>;
}

const defaultIntervalMs = 60_000;
// A session that only asked about a PR (it did not publish it) stops owning it a day after it last
// asked: long enough for a review round or an overnight wait, short enough that PRs looked at once
// do not stay polled for weeks (ADR 0045, follow-up).
const askedExpiryMs = 24 * 60 * 60_000;
// The most PRs one session may own by asking alone; past it, the session drops the one it asked
// about least lately. Below the 25 PRs one query holds, so one session's questions never cost a
// second point a minute on their own. PRs a session published are not counted, nor dropped.
const maxAskedPerSession = 20;

const liveness =
  (sessions: PrPollerOptions['sessions']) =>
  (session: string): boolean => {
    // Only a session the store does not have is gone; any other error keeps it for now, so a
    // passing database error never releases owners and deletes their rows.
    try {
      return !sessions.get(session).archived;
    } catch (error) {
      return !(error instanceof DaemonError && error.code === 'not_found');
    }
  };

interface Loop {
  tick: () => Promise<void>;
  polled: (signal?: AbortSignal) => Promise<boolean>;
  start: () => void;
  stop: () => void;
}

// The callers of `polled`, woken together at a poll's end (true) or at the stop (false). One
// whose signal aborts leaves the list at once and is never woken: its caller has gone.
const waitList = () => {
  let waiters: ((polled: boolean) => void)[] = [];
  return {
    add: (signal?: AbortSignal): Promise<boolean> =>
      new Promise((resolve) => {
        if (signal?.aborted === true) return;
        const leave = (): void => {
          waiters = waiters.filter((w) => w !== wake);
        };
        // Woken, it stops listening, so a long wait's polls do not pile listeners on one signal.
        const wake = (polled: boolean): void => {
          signal?.removeEventListener('abort', leave);
          resolve(polled);
        };
        waiters.push(wake);
        signal?.addEventListener('abort', leave, { once: true });
      }),
    wake: (polled: boolean): void => {
      const woken = waiters;
      waiters = [];
      for (const resolve of woken) resolve(polled);
    },
  };
};

// One chain of polls: a tick cancels the one scheduled and schedules the next; a tick while one
// is in flight joins it, so two chains never run and two fetches never apply out of order.
const loop = (
  schedule: PrPollerOptions['schedule'],
  poll: () => Promise<number>,
  intervalMs: number,
): Loop => {
  let cancel: (() => void) | null = null;
  let flight: Promise<void> | null = null;
  let stopped = false;
  const waiters = waitList();
  const run = async (): Promise<void> => {
    cancel?.();
    cancel = null;
    // Nothing a poll throws ends the chain: the timer calls `tick` unawaited.
    const delay = await poll().catch((error: unknown) => {
      console.error(`flux daemon: PR poller: ${String(error)}`);
      return intervalMs;
    });
    waiters.wake(!stopped);
    if (!stopped) cancel = schedule(() => void tick(), delay);
  };
  const tick = (): Promise<void> => {
    if (stopped) return Promise.resolve();
    flight ??= run().finally(() => {
      flight = null;
    });
    return flight;
  };
  return {
    tick,
    polled: (signal) => (stopped ? Promise.resolve(false) : waiters.add(signal)),
    start: () => {
      cancel = schedule(() => void tick(), intervalMs);
    },
    stop: () => {
      stopped = true;
      cancel?.();
      cancel = null;
      waiters.wake(false);
    },
  };
};

// The list a start begins from. The box's first start of a poller reads it from the logs, every
// PR with nothing told about it recorded quietly (ADR 0045 § 6); every later start reads the rows
// the last daemon kept, so what changed while it was down is told.
const restore = (options: PrPollerOptions, cache: PrCache, live: (s: string) => boolean): void => {
  const { store, log } = options;
  if (!store.seeded()) {
    for (const e of prPollerSeed.start(log.prHistory(), live)) {
      cache.watch(e.session, e.ref, e.baseline);
    }
    store.markSeeded();
    return;
  }
  for (const row of store.all()) {
    if (live(row.session) && !row.baseline.merged) {
      cache.watch(row.session, row.ref, row.baseline, row.asked ?? undefined);
    } else store.drop(row.session, row.ref);
  }
};

// A list that cannot be read back starts empty rather than failing the daemon's start.
const begin = (options: PrPollerOptions, cache: PrCache, live: (s: string) => boolean): void => {
  try {
    restore(options, cache, live);
  } catch (error) {
    console.error(`flux daemon: PR poller: watch list unread: ${String(error)}`);
  }
};

// Nothing is written once the daemon stops: the database may be closing under a poll in flight.
const guarded = (store: PrWatchStore, stopped: () => boolean): Parameters<typeof prCache>[0] => ({
  put: (...row) => {
    if (!stopped()) store.put(...row);
  },
  drop: (...row) => {
    if (!stopped()) store.drop(...row);
  },
});

// The cache the fetcher applies an answer to, every state it puts (or a PR GitHub says is gone)
// noted in `known` first, so the tools can read it even after the PR leaves the list; and where
// it reports a PR GitHub refused to answer about.
const sighted = (
  cache: PrCache,
  known: PrKnown,
  now: () => string,
): Pick<PrPollerFetchOptions, 'cache' | 'refused' | 'lastState'> => ({
  cache: {
    ...cache,
    put: (ref, state) => {
      known.see(ref, state, now());
      cache.put(ref, state);
    },
    forget: (ref) => {
      known.see(ref, null, now());
      cache.forget(ref);
    },
  },
  lastState: (ref) => known.get(ref)?.state,
  refused: (ref, why) => {
    known.see(ref, null, now(), why);
  },
});

// Adds one owner to the watch list, its baseline seeded from what its log already says: one that
// published the PR at `since`, or one that asked about it at `asked`, which counts what it reads
// as told. An owner already there that asks again is marked as asking now; one that publishes it
// is kept from then on.
const watcher =
  (options: PrPollerOptions, cache: PrCache, live: (s: string) => boolean, known: PrKnown) =>
  (session: string, ref: PrRef, since?: string, asked?: string): void => {
    if (!live(session)) return;
    if (cache.asked(ref, session) !== undefined) {
      cache.mark(ref, session, asked ?? null);
      return;
    }
    const at = since ?? asked ?? (options.now?.() ?? new Date()).toISOString();
    const seeded = prPollerSeed.one(options.log.prHistory(session), ref, at);
    const base = asked === undefined ? seeded : prPollerSeed.read(seeded, known.get(ref)?.state);
    cache.watch(session, ref, base, asked);
  };

// Watches each PR an event says was published. Called from the emitter of whatever logged the
// event, which must not fail for the poller.
const observer =
  (watch: ReturnType<typeof watcher>) =>
  (event: FluxEvent): void => {
    try {
      const ref = prPollerSeed.publishedRef(event);
      if (ref !== null) watch(event.session, ref, event.ts);
    } catch (error) {
      console.error(`flux daemon: PR poller: watching: ${String(error)}`);
    }
  };

// What a poll writes through, silent once the poller has halted: a poll in flight then logs
// nothing, as agents are being stopped under it, and wakes no one. The subscription's `told` never
// throws into a poll.
const haltable = (
  options: PrPollerOptions,
  halted: () => boolean,
): Pick<PrPollerFetchOptions, 'log'> & Required<Pick<PrPollerFetchOptions, 'told'>> => ({
  log: { append: (session, input) => (halted() ? null : options.log.append(session, input)) },
  told: (session, changes) => {
    if (halted()) return;
    try {
      options.told?.(session, changes);
    } catch (error) {
      console.error(`flux daemon: PR poller: waking ${session}: ${String(error)}`);
    }
  },
});

// Rejects once the poller has halted, a read then in flight too: it logged nothing, so nobody may
// act on it.
const refresher =
  (fetcher: PrPollerFetch, halted: () => boolean): PrPollerFetch['refresh'] =>
  async (refs, held) => {
    const stopping = new Error('the daemon is stopping');
    if (halted()) throw stopping;
    const read = await fetcher.refresh(refs, held);
    if (halted()) throw stopping;
    return read;
  };

export const prPoller = (options: PrPollerOptions): PrPoller => {
  const { store } = options;
  let halted = false;
  let stopped = false;
  const cache = prCache(guarded(store, () => stopped));
  const live = liveness(options.sessions);
  const intervalMs = options.intervalMs ?? defaultIntervalMs;
  const known = prKnown();
  const stamp = (): string => (options.now?.() ?? new Date()).toISOString();
  const tools = sighted(cache, known, stamp);
  const gate = haltable(options, () => halted);
  const fetcher = prPollerFetch({ ...options, ...tools, ...gate, intervalMs, live });
  const polls = loop(
    options.schedule,
    async () => {
      cache.prune(live);
      cache.expire(new Date(Date.parse(stamp()) - askedExpiryMs).toISOString());
      return fetcher.poll();
    },
    intervalMs,
  );
  const watch = watcher(options, cache, live, known);
  return {
    start: () => {
      begin(options, cache, live);
      polls.start();
    },
    halt: () => {
      halted = true;
      polls.stop();
    },
    stop: () => {
      halted = true;
      stopped = true;
      polls.stop();
    },
    observe: observer(watch),
    watch: (session, ref) => {
      watch(session, ref, undefined, stamp());
      cache.trim(session, maxAskedPerSession, ref);
    },
    tick: polls.tick,
    refresh: refresher(fetcher, () => halted),
    settle: fetcher.settle,
    polled: polls.polled,
    known: known.get,
    cache,
  };
};
