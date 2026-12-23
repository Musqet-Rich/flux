import type { PrChanged } from '@flux/protocol';

import type { EventInput } from './create-event-log.ts';
import type { PrCache } from './pr-cache.ts';
import type { Baseline } from './pr-poller-baseline.ts';
import { prPollerBaseline } from './pr-poller-baseline.ts';
import { prPollerDiff } from './pr-poller-diff.ts';
import type { PollResult, PrState, RateLimit } from './pr-poller-parse.ts';
import { prPollerParse } from './pr-poller-parse.ts';
import { prPollerQuery } from './pr-poller-query.ts';
import type { PrRef } from './pr-poller-ref.ts';
import { prPollerRef } from './pr-poller-ref.ts';
import { prPollerRefresh } from './pr-poller-refresh.ts';

// One poll of the watch list (ADR 0045 § 3, § 4): no call at all when it is empty, else the
// batched queries, then each owning session's `pr.changed` events. Returns how long to wait
// before the next poll: the interval, longer while GitHub keeps failing, and until the reset
// when the GraphQL budget runs low.

export interface PrPollerFetchOptions {
  log: { append: (session: string, input: EventInput) => unknown };
  cache: PrCache;
  graphql: (query: string) => Promise<string>;
  // Whether a session may still be told anything: it exists and is not archived.
  live: (session: string) => boolean;
  // A PR GitHub answered null about without saying it does not exist, and the error type it gave.
  refused?: (ref: PrRef, why: string) => void;
  // What GitHub last said of a PR, watched or not (pr-known.ts); null when it says there is none.
  lastState?: (ref: PrRef) => PrState | null | undefined;
  // The PR subscription (ADR 0063 § 7): what one poll told one owner about one PR, once it is in
  // the log, so the owner can be woken (pr-subscription.ts picks what wakes).
  told?: (session: string, changes: PrChanged[]) => void;
  now?: () => Date;
  intervalMs: number;
}

// Points left in the hour's GraphQL budget below which the poller waits for the reset, leaving
// the rest to the operator's own `gh`.
const reserve = 200;
const maxBackoffMs = 30 * 60_000;
const rateLimitedMs = 15 * 60_000;

// Appends what changed to `written` as it reaches the log, advancing the baseline past each
// payload, so an append that fails leaves only the untold changes to tell on the next poll.
// False once the poller has halted: the rest is told by the next daemon, from this baseline.
const append = (
  options: PrPollerFetchOptions,
  ref: PrRef,
  session: string,
  from: { changes: PrChanged[]; base: Baseline; written: PrChanged[] },
): boolean => {
  let { base } = from;
  for (const payload of from.changes) {
    if (options.log.append(session, { type: 'pr.changed', payload }) === null) return false;
    from.written.push(payload);
    base = prPollerBaseline.after(base, payload);
    options.cache.setBaseline(ref, session, base);
  }
  return true;
};

// Tells one owner what changed, then hands what reached its log to `told` however the rest went
// (a halt, a row that would not take its baseline), so a change logged always wakes its owner.
const tell = (options: PrPollerFetchOptions, ref: PrRef, session: string, state: PrState): void => {
  const { cache } = options;
  const owner = cache.owners(ref).find(([s]) => s === session);
  if (owner === undefined) return;
  const { changes, next } = prPollerDiff(owner[1], state);
  const written: PrChanged[] = [];
  try {
    if (!append(options, ref, session, { changes, base: owner[1], written })) return;
    if (next.merged || next.closed) cache.release(ref, session);
    else cache.setBaseline(ref, session, next);
  } finally {
    if (written.length > 0) options.told?.(session, written);
  }
};

// Applies one owner's share of an answer.
const applyOwner = (options: PrPollerFetchOptions, ref: PrRef, session: string, state: PrState) => {
  // Archived while the query was out: it owns nothing now and is told nothing.
  if (options.live(session)) tell(options, ref, session, state);
  else options.cache.release(ref, session);
};

// Applies one query's answer. An owner whose append or row write fails (its log or the table
// refused it) keeps the baseline it reached and is told the rest on the next poll; the other owners
// are told now, and the poll is not a failure: GitHub answered, so nothing backs off.
const apply = (options: PrPollerFetchOptions, result: PollResult, refs: PrRef[]): void => {
  const { cache } = options;
  for (const ref of refs) {
    const state = result.prs.get(prPollerRef.key(ref));
    if (state === undefined) {
      const why = result.refused.get(prPollerRef.key(ref));
      if (why !== undefined) options.refused?.(ref, why);
      continue;
    }
    // GitHub says the PR does not exist, or this login can no longer see it.
    if (state === null) {
      try {
        cache.forget(ref);
      } catch (error) {
        console.error(
          `flux daemon: PR poller: forgetting ${prPollerRef.key(ref)}: ${String(error)}`,
        );
      }
      continue;
    }
    cache.put(ref, state);
    for (const [session] of cache.owners(ref)) {
      try {
        applyOwner(options, ref, session, state);
      } catch (error) {
        // Retried next poll from the baseline it reached.
        console.error(`flux daemon: PR poller: telling ${session}: ${String(error)}`);
      }
    }
  }
};

const untilReset = (limit: RateLimit | null, now: Date): number => {
  if (limit === null || limit.remaining >= reserve) return 0;
  const reset = Date.parse(limit.resetAt);
  return Number.isFinite(reset) ? Math.max(0, reset - now.getTime()) + 1000 : 0;
};

const backoff = (intervalMs: number, failures: number, error: unknown): number => {
  const doubled = Math.min(intervalMs * 2 ** Math.min(failures, 10), maxBackoffMs);
  const limited = error instanceof Error && /rate limit|abuse/iu.test(error.message);
  return limited ? Math.max(doubled, rateLimitedMs) : doubled;
};

// One read of just `refs`, watched or not, outside the polls: it moves neither their schedule nor
// their backoff, and rejects when GitHub fails. Resolves with the PRs GitHub gave no answer about.
const ask =
  (options: PrPollerFetchOptions) =>
  (refs: PrRef[], told: (session: string, changes: PrChanged[]) => void): Promise<PrRef[]> =>
    prPollerQuery(refs).reduce<Promise<PrRef[]>>(async (prior, { query, slots }) => {
      const unread = await prior;
      const result = prPollerParse(await options.graphql(query), slots);
      const asked = slots.map((slot) => slot.ref);
      apply({ ...options, told }, result, asked);
      const answered = (key: string): boolean => result.prs.has(key) || result.refused.has(key);
      return [...unread, ...asked.filter((ref) => !answered(prPollerRef.key(ref)))];
    }, Promise.resolve([]));

// Logs what is known of each PR one session owns, as a poll would, but leaves the session untold:
// returns what tells it.
const settle =
  (options: PrPollerFetchOptions) =>
  (session: string): (() => void) => {
    const news: PrChanged[][] = [];
    const told = (_session: string, changes: PrChanged[]): void => void news.push(changes);
    for (const ref of options.cache.refs()) {
      const state = options.lastState?.(ref) ?? null;
      if (state !== null) applyOwner({ ...options, told }, ref, session, state);
    }
    return () => {
      for (const changes of news.splice(0)) options.told?.(session, changes);
    };
  };

export interface PrPollerFetch {
  poll: () => Promise<number>;
  settle: (session: string) => () => void;
  refresh: ReturnType<typeof prPollerRefresh>['refresh'];
}

export const prPollerFetch = (options: PrPollerFetchOptions): PrPollerFetch => {
  const now = options.now ?? ((): Date => new Date());
  let failures = 0;
  const poll = async (): Promise<number> => {
    const refs = options.cache.refs();
    if (refs.length === 0) {
      failures = 0;
      return options.intervalMs;
    }
    let wait = 0;
    try {
      // One query after another, not at once: a budget run low stops the rest.
      wait = await prPollerQuery(refs).reduce(async (prior, { query, slots }) => {
        const waiting = await prior;
        if (waiting > 0) return waiting;
        const result = prPollerParse(await options.graphql(query), slots);
        apply(options, result, options.cache.refs());
        return untilReset(result.rateLimit, now());
      }, Promise.resolve(0));
    } catch (error) {
      failures += 1;
      console.error(`flux daemon: PR poller: ${String(error)}`);
      return backoff(options.intervalMs, failures, error);
    }
    failures = 0;
    if (wait > options.intervalMs) {
      const minutes = String(Math.ceil(wait / 60_000));
      console.error(
        `flux daemon: PR poller: GitHub's GraphQL budget is low: no poll for ${minutes} min, until it resets`,
      );
    }
    return Math.max(options.intervalMs, wait);
  };
  const { alone, refresh } = prPollerRefresh(ask(options), (session, changes) => {
    options.told?.(session, changes);
  });
  return { poll: () => alone(poll), refresh, settle: settle(options) };
};
