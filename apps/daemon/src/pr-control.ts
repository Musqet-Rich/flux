import { guards } from '@flux/protocol';

import type { ControlRequest } from './create-control-socket.ts';
import type { EventLog } from './create-event-log.ts';
import { DaemonError } from './daemon-error.ts';
import type { PrSighting } from './pr-known.ts';
import type { PrPoller } from './pr-poller.ts';
import type { PrRef } from './pr-poller-ref.ts';
import { prPollerRef } from './pr-poller-ref.ts';
import { prPollerSeed } from './pr-poller-seed.ts';

// The daemon's side of flux_pr (ADR 0045, Consequences; ADR 0063 § 7): `pr.status` answers from
// what the one poller last read, so an agent learns its PR's checks, reviews and merge without a
// GitHub call of its own. Asking adds the PR to the watch list with the caller as an owner (§ 1),
// so from then on its session is told `pr.changed` and woken (pr-subscription.ts). It never calls
// GitHub itself: a PR not yet fetched is answered after the next poll, within 90 seconds.

type StatusRequest = Extract<ControlRequest, { type: 'pr.status' }>;

export interface PrControlOptions {
  prPoller: Pick<PrPoller, 'watch' | 'known' | 'polled' | 'cache'>;
  log: Pick<EventLog, 'prHistory'>;
  now?: () => number;
}

// How a call ended: `known`, or `stale` when the last read is old (GitHub failing, the poller
// backing off); `pending` (nothing read yet), `gone` (GitHub says no such PR), `refused` (GitHub
// will not say, `FORBIDDEN` behind SSO, say), or `told` (this session's log says it merged, and a
// merged PR is never polled again, § 1).
export type PrOutcome = 'known' | 'stale' | 'pending' | 'gone' | 'refused' | 'told';

export interface PrAnswer {
  repo: string;
  number: number;
  outcome: PrOutcome;
  sighting: PrSighting | null;
}

// A status of a PR not read yet waits for the poll that reads it, but not through a backoff.
const statusWaitMs = 90_000;
// A sighting older than this is not an answer (`fresh`): a few missed one-minute polls.
const freshMs = 3 * 60_000;

const { isFilledString, isInteger, isOptional } = guards;

const isRef = (v: Record<string, unknown>): boolean =>
  isFilledString(v['session']) && isFilledString(v['repo']) && isInteger(v['number'], 1);

// The control-socket guard (create-control-socket.ts).
const isPrRequest = (v: Record<string, unknown>): boolean =>
  v['type'] === 'pr.status' &&
  isRef(v) &&
  isOptional(v['timeoutMs'], (n): n is number => isInteger(n, 1));

const refOf = (request: StatusRequest): PrRef => {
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

export const prControl: {
  is: (v: Record<string, unknown>) => boolean;
  status: typeof status;
} = { is: isPrRequest, status };
