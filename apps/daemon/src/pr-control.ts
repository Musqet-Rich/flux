import { guards } from '@flux/protocol';

import type { ControlRequest } from './create-control-socket.ts';
import type { EventLog } from './create-event-log.ts';
import { DaemonError } from './daemon-error.ts';
import type { PrSighting } from './pr-known.ts';
import type { PrState } from './pr-poller-parse.ts';
import type { PrPoller } from './pr-poller.ts';
import type { PrRef } from './pr-poller-ref.ts';
import { prPollerRef } from './pr-poller-ref.ts';
import { prPollerSeed } from './pr-poller-seed.ts';
import type { PrUntil } from './pr-wait-since.ts';
import { prWaitSince } from './pr-wait-since.ts';

// The daemon's side of the Flux PR tools (ADR 0045, Consequences): `pr.status` (flux_pr_status)
// and `pr.wait` (flux_pr_wait) answer from what the one poller last read, so an agent learns its
// PR's checks, reviews and merge without a GitHub call of its own. Asking adds the PR to the watch
// list with the caller as an owner (§ 1), so from then on its session is told `pr.changed` too.
// Neither ever calls GitHub itself: a PR not yet fetched is answered after the next poll.

type StatusRequest = Extract<ControlRequest, { type: 'pr.status' }>;
type WaitRequest = Extract<ControlRequest, { type: 'pr.wait' }>;

export interface PrControlOptions {
  prPoller: Pick<PrPoller, 'watch' | 'known' | 'polled' | 'cache'>;
  log: Pick<EventLog, 'prHistory'>;
  now?: () => number;
  // When this daemon started (epoch ms): a re-issued wait counts only what it logged
  // (pr-wait-since.ts).
  booted: number;
}

export type { PrUntil } from './pr-wait-since.ts';

// How a call ended. A status: `known`, or `stale` when the last read is old (GitHub failing, the
// poller backing off). A wait (pr-wait-since.ts): `met`, `ended` (merged or closed first), `stuck`
// (`clean` needs the agent), `moved` (the head moved past the commit it named), `timeout`, or
// `unwatched` (the PR left the list: its owners archived, or no longer asking about it), or
// `no_checks` (a `checks` wait on a head that has shown no check for the grace). Either:
// `pending` (nothing read yet), `gone` (GitHub says no such PR), `refused` (GitHub will not
// say, `FORBIDDEN` behind SSO, say), or `told` (this session's log says it merged, and a merged
// PR is never polled again, § 1).
export type PrOutcome =
  | 'known'
  | 'stale'
  | 'met'
  | 'ended'
  | 'stuck'
  | 'moved'
  | 'timeout'
  | 'unwatched'
  | 'no_checks'
  | 'pending'
  | 'gone'
  | 'refused'
  | 'told';

export interface PrAnswer {
  repo: string;
  number: number;
  outcome: PrOutcome;
  sighting: PrSighting | null;
}

const untils: readonly PrUntil[] = ['checks', 'review', 'clean', 'merged', 'change'];
// A wait is the agent's whole turn blocked on the PR; past this it should look again itself.
const maxWaitMs = 60 * 60_000;
const defaultWaitMs = 30 * 60_000;
// A status of a PR not read yet waits for the poll that reads it, but not through a backoff.
const statusWaitMs = 90_000;
// A sighting older than this is not an answer (`fresh`): a few missed one-minute polls.
const freshMs = 3 * 60_000;

const { isFilledString, isInteger, isOneOf, isOptional } = guards;

const isRef = (v: Record<string, unknown>): boolean =>
  isFilledString(v['session']) && isFilledString(v['repo']) && isInteger(v['number'], 1);

// The control-socket guard for both verbs (create-control-socket.ts).
const isPrRequest = (v: Record<string, unknown>): boolean => {
  const timed = isOptional(v['timeoutMs'], (n): n is number => isInteger(n, 1));
  if (v['type'] === 'pr.status') return isRef(v) && timed;
  return (
    v['type'] === 'pr.wait' &&
    isRef(v) &&
    isOneOf(v['until'], untils) &&
    isOptional(v['sha'], (s): s is string => isFilledString(s) && /^[0-9a-f]{7,40}$/iu.test(s)) &&
    isOptional(v['since'], (n): n is number => isInteger(n, 1)) &&
    isOptional(v['background'], (b): b is true => b === true) &&
    timed
  );
};

const refOf = (request: StatusRequest | WaitRequest): PrRef => {
  const ref = prPollerRef.parse(request.repo, request.number);
  if (ref === null) {
    throw new DaemonError(
      'bad_params',
      `not a GitHub pull request: ${request.repo}#${request.number}`,
    );
  }
  return ref;
};

const watched = (options: PrControlOptions, ref: PrRef): boolean =>
  options.prPoller.cache.owners(ref).length > 0;

const aborted = (signal?: AbortSignal): boolean => signal?.aborted === true;

const clock = (options: PrControlOptions): (() => number) => options.now ?? Date.now;

type Woken = 'polled' | 'halted' | 'timeout' | 'aborted';

// Resolves at the next poll's end, at the poller's halt, when the time runs out, or when the
// caller goes away, whichever is first, saying which.
const nextPoll = async (
  options: PrControlOptions,
  ms: number,
  signal?: AbortSignal,
): Promise<Woken> => {
  if (aborted(signal)) return 'aborted';
  const ends: { timer?: NodeJS.Timeout; abort: () => void } = { abort: () => {} };
  const cut = new Promise<Woken>((resolve) => {
    ends.timer = setTimeout(resolve, ms, 'timeout');
    ends.abort = () => {
      resolve('aborted');
    };
    signal?.addEventListener('abort', ends.abort);
  });
  const polled = options.prPoller.polled(signal).then((p): Woken => (p ? 'polled' : 'halted'));
  try {
    return await Promise.race([polled, cut]);
  } finally {
    clearTimeout(ends.timer);
    signal?.removeEventListener('abort', ends.abort);
  }
};

const answer = (ref: PrRef, outcome: PrOutcome, sighting?: PrSighting): PrAnswer => ({
  repo: prPollerRef.repoOf(ref),
  number: ref.number,
  outcome,
  sighting: sighting ?? null,
});

// A sighting a call may answer from: one read lately, or a merge, which never changes. An older
// one is of a PR nobody watched since (its owners archived), or one GitHub has been failing on.
const fresh = (options: PrControlOptions, seen?: PrSighting): PrSighting | undefined =>
  seen !== undefined &&
  (seen.state?.state === 'MERGED' || clock(options)() - Date.parse(seen.at) <= freshMs)
    ? seen
    : undefined;

// How long the head read has been watched for checks: since the poller first read it
// (pr-known.ts), or since the wait began if that is later, as CI can start on an old head without
// a push (a draft marked ready, a label, a re-run).
const headAge = (options: PrControlOptions, seen: PrSighting, started: number): number =>
  clock(options)() - Math.max(Date.parse(seen.headSince ?? seen.at), started);

// Whether a `checks` or `clean` verdict may stand on this read (pr-wait-met.ts): GitHub was
// asked after the wait began, so what the agent did just before waiting (a label that arms CI, a
// re-run, a push) is in it; and it is not the first read to show a new label set, as CI a label
// starts may take GitHub a moment to list (a labelling whose run has not completed yet, the same
// label set re-armed, is judged in pr-wait-met.ts). A read with no poll start known counts from
// its time.
const firm = (seen: PrSighting, started: number): boolean =>
  Date.parse(seen.asked ?? seen.at) >= started && seen.relabelled !== true;

// Settled: nothing more will happen to it, or GitHub says it does not exist. Asking about such a PR does
// not watch it, so it costs no query and logs no history into the asking session.
// A refusal is not settled: the asker is watched, so it keeps being asked about whatever happens
// to its other owners.
const settledState = (seen: PrSighting): boolean =>
  seen.state === null ? seen.refused === undefined : seen.state.state !== 'OPEN';

// Adds the caller as an owner, unless a fresh sighting already settles the PR. A PR its log says
// merged is refused by the watch list (§ 1), and is answered from the log when nothing read says
// more.
const begin = (options: PrControlOptions, session: string, ref: PrRef): PrAnswer | null => {
  const seen = fresh(options, options.prPoller.known(ref));
  if (seen !== undefined && settledState(seen)) return null;
  options.prPoller.watch(session, ref);
  if (seen !== undefined || watched(options, ref)) return null;
  const now = new Date(clock(options)()).toISOString();
  const told = prPollerSeed.one(options.log.prHistory(session), ref, now).merged;
  return told ? answer(ref, 'told') : null;
};

// A sighting with no state: GitHub said the PR does not exist, or refused to say.
const unread = (ref: PrRef, seen: PrSighting): PrAnswer =>
  answer(ref, seen.refused === undefined ? 'gone' : 'refused', seen);

// Waits, poll by poll, until the PR has been read lately, it is no longer watched, the time runs
// out or the poller halts. A poll already running when the PR joined the list did not ask about
// it, so one poll's end is not enough.
const read = async (
  options: PrControlOptions,
  ref: PrRef,
  deadline: number,
  signal?: AbortSignal,
): Promise<void> => {
  if (fresh(options, options.prPoller.known(ref)) !== undefined || !watched(options, ref)) return;
  const left = deadline - clock(options)();
  if (left <= 0) return;
  if ((await nextPoll(options, left, signal)) === 'polled')
    await read(options, ref, deadline, signal);
};

const status = async (
  options: PrControlOptions,
  request: StatusRequest,
  signal?: AbortSignal,
): Promise<PrAnswer> => {
  const ref = refOf(request);
  const settled = begin(options, request.session, ref);
  if (settled !== null) return settled;
  const waitMs = Math.min(request.timeoutMs ?? statusWaitMs, statusWaitMs);
  await read(options, ref, clock(options)() + waitMs, signal);
  // Whatever was last read, however old: an old one says so.
  const seen = options.prPoller.known(ref);
  if (seen === undefined) return answer(ref, 'pending');
  if (seen.state === null) return unread(ref, seen);
  return answer(ref, fresh(options, seen) === undefined ? 'stale' : 'known', seen);
};

interface Waiting {
  request: WaitRequest;
  ref: PrRef;
  // When the wait began, and when it gives up.
  started: number;
  deadline: number;
  // What the wait is measured against: the state when it began, or the first one read.
  from: PrState | null;
  // A re-issued wait's first start (pr-wait-since.ts), held to its longest run back.
  since?: number;
  // The last read before the one now, if any: a sighting, so a poll that read nothing new (it
  // failed, or skipped the PR) is not taken for a second read.
  prior?: PrSighting;
  signal: AbortSignal | undefined;
}

// The state a wait is measured from, and the one just read.
interface States {
  from: PrState;
  now: PrState;
}

// Whether the last read answers the wait; null while it does not.
const judge = (options: PrControlOptions, w: Waiting, seen: PrSighting, states: States) => {
  const { ref, request } = w;
  const { until, sha } = request;
  const history = () => options.log.prHistory(request.session);
  const prior = w.prior?.state && w.prior !== seen ? { prior: w.prior.state } : {};
  const measure = {
    until,
    ...states,
    headAgeMs: headAge(options, seen, w.started),
    firm: firm(seen, w.started),
    nowMs: Date.parse(seen.asked ?? seen.at),
    ...prior,
    ...(sha === undefined ? {} : { sha }),
  };
  const since = w.since === undefined ? undefined : { at: w.since, booted: options.booted };
  return prWaitSince.met(measure, since, history, ref);
};

// One look at the PR, then, while nothing answers, the next poll and another look.
const look = async (options: PrControlOptions, w: Waiting): Promise<PrAnswer> => {
  const { ref } = w;
  const seen = fresh(options, options.prPoller.known(ref));
  if (seen?.state === null) return unread(ref, seen);
  const from = w.from ?? seen?.state ?? null;
  if (seen?.state && from !== null) {
    const outcome = judge(options, w, seen, { from, now: seen.state });
    if (outcome !== null) return answer(ref, outcome, seen);
  }
  const last = seen ?? options.prPoller.known(ref);
  // Out of time: an old last read says it is old, since it may already be the answer.
  const out = (): PrAnswer => answer(ref, seen === last ? 'timeout' : 'stale', last);
  if (w.deadline - clock(options)() <= 0 || aborted(w.signal)) return out();
  // A PR no longer watched (its owners archived, a row that failed) will not be read again.
  if (!watched(options, ref)) return answer(ref, 'unwatched', last);
  const woken = await nextPoll(options, w.deadline - clock(options)(), w.signal);
  if (woken === 'halted') return halted(options, { ...w, from }, seen);
  // Each read is a new sighting; the same one again is no read at all.
  const next = seen === undefined || seen === w.prior ? w : { ...w, prior: seen };
  return woken === 'polled' ? look(options, { ...next, from }) : out();
};

// The daemon is stopping. A poll that halted part way may already have logged a change and
// moved the baseline past it, so the next daemon would not see it: one last look at what was
// read, then the refusal the client carries to the next daemon (control-lost.ts).
const halted = (options: PrControlOptions, w: Waiting, before: PrSighting | undefined) => {
  const seen = fresh(options, options.prPoller.known(w.ref));
  const from = w.from ?? seen?.state ?? null;
  if (seen?.state && seen !== before && from !== null) {
    const after = before === undefined ? w : { ...w, prior: before };
    const outcome = judge(options, after, seen, { from, now: seen.state });
    if (outcome !== null) return answer(w.ref, outcome, seen);
  }
  throw new DaemonError('internal', 'the daemon is stopping; ask again once it is back');
};

// `capMs` is the longest the wait may run, and run back (`since`): a blocking wait's hour, or a
// background wait's day (create-pr-wakes.ts, ADR 0058).
const wait = async (
  options: PrControlOptions,
  request: WaitRequest,
  signal?: AbortSignal,
  capMs = maxWaitMs,
): Promise<PrAnswer> => {
  const ref = refOf(request);
  const started = clock(options)();
  const deadline = started + Math.min(request.timeoutMs ?? defaultWaitMs, capMs);
  const settled = begin(options, request.session, ref);
  if (settled !== null) return settled;
  const from = fresh(options, options.prPoller.known(ref))?.state ?? null;
  // A `since` is held between the longest a wait runs back and now.
  const since =
    request.since === undefined
      ? {}
      : { since: Math.min(Math.max(request.since, started - capMs), started) };
  return look(options, { request, ref, started, deadline, from, signal, ...since });
};

export const prControl: {
  is: (v: Record<string, unknown>) => boolean;
  status: typeof status;
  wait: typeof wait;
} = { is: isPrRequest, status, wait };
