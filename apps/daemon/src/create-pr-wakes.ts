import type { ControlRequest } from './create-control-socket.ts';
import { DaemonError } from './daemon-error.ts';
import type { PrAnswer, PrControlOptions, PrUntil } from './pr-control.ts';
import { prControl } from './pr-control.ts';
import type { PrRef } from './pr-poller-ref.ts';
import { prPollerRef } from './pr-poller-ref.ts';
import { prToolsText } from './pr-tools-text.ts';
import type { PrWake, PrWakeStore } from './pr-wake-store.ts';

// The background `flux_pr_wait` (ADR 0058): the call returns at once and the daemon keeps the
// wait, judged by the same rules as a blocking one (pr-control.ts). When it ends, however it ends,
// the session is sent one message as the `pr` source, in the words the blocking call would have
// returned. Each wait is a `pr_wake` row (pr-wake-store.ts) while it is pending, so a restart runs
// it again (`resume`) with `since` set to when it began, and the router and the tree read the
// session as waiting on the PR. A daemon stopping mid-wait keeps the row and tells no one.

type WaitRequest = Extract<ControlRequest, { type: 'pr.wait' }>;

// What the tool tells the agent: what is watched and until when, and whether it replaced a wait
// on the same PR.
export interface PrWakeStarted {
  repo: string;
  number: number;
  until: PrUntil;
  deadline: string;
  replaced: boolean;
}

export interface PrWakeSinks {
  // Writes the text to the session as the `pr` source; resolves without writing to an archived
  // session, and rejects `not_found` for one deleted.
  send: (session: string, text: string) => Promise<void>;
  // A wait started or ended: the tree rows' chip may have moved.
  changed: () => void;
}

export interface PrWakes {
  connect: (sinks: PrWakeSinks) => void;
  // Refused `conflict` past the session's 10 pending waits, `bad_params` for no GitHub PR.
  start: (request: WaitRequest) => PrWakeStarted;
  // After the poller has started: every kept wait runs again.
  resume: () => void;
  // The daemon is stopping: every wait is let go, its row kept for the next start.
  stop: () => void;
}

export interface PrWakesOptions {
  store: PrWakeStore;
  prs: PrControlOptions;
}

const defaultMs = 60 * 60_000;
const maxMs = 24 * 60 * 60_000;
const maxPending = 10;
// A kept wait whose deadline passed while the daemon was down gets one look: the first poll.
const lookMs = 90_000;

interface State {
  runs: Map<string, AbortController>;
  sinks: PrWakeSinks | null;
  stopped: boolean;
}

const keyOf = (session: string, ref: PrRef): string => `${session} ${prPollerRef.key(ref)}`;

const now = (o: PrWakesOptions): number => (o.prs.now ?? Date.now)();

const textOf = (w: PrWake, answer: PrAnswer): string =>
  `Background wait on ${prPollerRef.repoOf(w.ref)}#${String(w.ref.number)} ended: ` +
  prToolsText(answer, w.until);

// A deleted session is skipped quietly; any other failed send is logged, the wait gone either way
// (the agent still has the PR's `pr.changed` rows in its log).
const deliver = (st: State, w: PrWake, text: string): void => {
  const send = Promise.resolve().then(() => st.sinks?.send(w.session, text));
  send.catch((error: unknown) => {
    if (error instanceof DaemonError && error.code === 'not_found') return;
    console.error(
      `flux daemon: session ${w.session}: background PR wait not sent: ${String(error)}`,
    );
  });
};

// The wait settled. One replaced by a later wait on the same PR, or cut by the daemon's stop,
// says nothing; otherwise the session is told (`answer`) or, for a failure that is not the stop,
// the console, then its row goes. Told first, so a row or tree update that throws cannot keep the
// news from it; that throw is logged, and a row it leaves runs again at the next start.
type Ended = { answer: PrAnswer } | { error: unknown };

// Each step logs its own throw, so one cannot skip the other or crash the daemon.
const guarded = (session: string, what: string, step: () => void): void => {
  try {
    step();
  } catch (error) {
    console.error(`flux daemon: session ${session}: background PR wait ${what}: ${String(error)}`);
  }
};

const settle = (o: PrWakesOptions, st: State, w: PrWake, run: AbortController) => {
  const key = keyOf(w.session, w.ref);
  return (ended: Ended): void => {
    if (st.stopped || st.runs.get(key) !== run) return;
    st.runs.delete(key);
    guarded(w.session, 'not sent', () => {
      if ('answer' in ended) deliver(st, w, textOf(w, ended.answer));
      else throw ended.error;
    });
    guarded(w.session, 'not cleared', () => {
      o.store.drop(w.session, w.ref);
    });
    guarded(w.session, 'not shown', () => st.sinks?.changed());
  };
};

// The wait as a blocking call makes it, but held to a day, not an hour. `done` is called outside
// the try, so a throw of its own is not taken for the wait failing.
const watch = async (
  o: PrWakesOptions,
  request: WaitRequest,
  run: AbortController,
  done: (ended: Ended) => void,
): Promise<void> => {
  let ended: Ended;
  try {
    ended = { answer: await prControl.wait(o.prs, request, run.signal, maxMs) };
  } catch (error) {
    ended = { error };
  }
  done(ended);
};

const run = (o: PrWakesOptions, st: State, w: PrWake, since?: number): void => {
  const key = keyOf(w.session, w.ref);
  st.runs.get(key)?.abort();
  const controller = new AbortController();
  st.runs.set(key, controller);
  const left = w.deadline - now(o);
  const request: WaitRequest = {
    type: 'pr.wait',
    session: w.session,
    repo: prPollerRef.repoOf(w.ref),
    number: w.ref.number,
    until: w.until,
    ...(w.sha === undefined ? {} : { sha: w.sha }),
    timeoutMs: since === undefined ? Math.max(left, 1) : Math.max(left, lookMs),
    ...(since === undefined ? {} : { since }),
  };
  void watch(o, request, controller, settle(o, st, w, controller));
};

const refOf = (request: WaitRequest): PrRef => {
  const ref = prPollerRef.parse(request.repo, request.number);
  if (ref === null) {
    throw new DaemonError(
      'bad_params',
      `not a GitHub pull request: ${request.repo}#${request.number}`,
    );
  }
  return ref;
};

// § 2: one wait per session and PR, the latest replacing the pending one; at most 10 pending.
const start = (o: PrWakesOptions, st: State, request: WaitRequest): PrWakeStarted => {
  const ref = refOf(request);
  const key = prPollerRef.key(ref);
  const replaced = o.store.of(request.session).some((w) => prPollerRef.key(w.ref) === key);
  if (!replaced && o.store.of(request.session).length >= maxPending) {
    throw new DaemonError(
      'conflict',
      `this session already has ${String(maxPending)} background PR waits pending: let one end, ` +
        'or wait on one of those PRs again to replace its wait',
    );
  }
  const started = now(o);
  const deadline = started + Math.min(request.timeoutMs ?? defaultMs, maxMs);
  const sha = request.sha === undefined ? {} : { sha: request.sha };
  const w: PrWake = {
    session: request.session,
    ref,
    until: request.until,
    ...sha,
    started,
    deadline,
  };
  o.store.put(w);
  run(o, st, w);
  st.sinks?.changed();
  const repo = prPollerRef.repoOf(ref);
  const at = new Date(deadline).toISOString();
  return { repo, number: ref.number, until: w.until, deadline: at, replaced };
};

export const createPrWakes = (o: PrWakesOptions): PrWakes => {
  const st: State = { runs: new Map(), sinks: null, stopped: false };
  return {
    connect: (sinks) => {
      st.sinks = sinks;
    },
    start: (request) => start(o, st, request),
    resume: () => {
      st.stopped = false;
      for (const w of o.store.all()) run(o, st, w, w.started);
    },
    stop: () => {
      st.stopped = true;
      for (const controller of st.runs.values()) controller.abort();
      st.runs.clear();
    },
  };
};
