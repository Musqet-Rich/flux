import type { EventInput } from './create-event-log.ts';
import type { PrCache } from './pr-cache.ts';
import { prPollerBaseline } from './pr-poller-baseline.ts';
import { prPollerDiff } from './pr-poller-diff.ts';
import type { PollResult, PrState, RateLimit } from './pr-poller-parse.ts';
import { prPollerParse } from './pr-poller-parse.ts';
import { prPollerQuery } from './pr-poller-query.ts';
import type { PrRef } from './pr-poller-ref.ts';
import { prPollerRef } from './pr-poller-ref.ts';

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
  now?: () => Date;
  intervalMs: number;
}

// Points left in the hour's GraphQL budget below which the poller waits for the reset, leaving
// the rest to the operator's own `gh`.
const reserve = 200;
const maxBackoffMs = 30 * 60_000;
const rateLimitedMs = 15 * 60_000;

// Tells one owner what changed, advancing its baseline past each payload as it is appended, so
// an append that fails leaves only the untold changes to tell on the next poll.
const tell = (options: PrPollerFetchOptions, ref: PrRef, session: string, state: PrState): void => {
  const { cache, log } = options;
  const owner = cache.owners(ref).find(([s]) => s === session);
  if (owner === undefined) return;
  const { changes, next } = prPollerDiff(owner[1], state);
  let base = owner[1];
  for (const payload of changes) {
    // Null once the poller has halted: the rest is told by the next daemon, from this baseline.
    if (log.append(session, { type: 'pr.changed', payload }) === null) return;
    base = prPollerBaseline.after(base, payload);
    cache.setBaseline(ref, session, base);
  }
  if (next.merged || next.closed) cache.release(ref, session);
  else cache.setBaseline(ref, session, next);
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
const apply = (options: PrPollerFetchOptions, result: PollResult): void => {
  const { cache } = options;
  for (const ref of cache.refs()) {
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

export const prPollerFetch = (options: PrPollerFetchOptions): { poll: () => Promise<number> } => {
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
        apply(options, result);
        return untilReset(result.rateLimit, now());
      }, Promise.resolve(0));
    } catch (error) {
      failures += 1;
      console.error(`flux daemon: PR poller: ${String(error)}`);
      return backoff(options.intervalMs, failures, error);
    }
    failures = 0;
    return Math.max(options.intervalMs, wait);
  };
  return { poll };
};
