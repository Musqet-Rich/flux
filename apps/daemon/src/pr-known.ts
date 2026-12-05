import type { PrState } from './pr-poller-parse.ts';
import type { PrRef } from './pr-poller-ref.ts';
import { prPollerRef } from './pr-poller-ref.ts';

// What the poller last read from GitHub about each PR, and when, for the Flux PR tools
// (flux_pr_status, flux_pr_wait). Unlike the cache's state it outlives the watch: the poll that
// sees a merge also releases the PR, and an agent waiting on that merge must still read it. A
// null state is GitHub saying the PR does not exist, or that this login cannot see it. Memory
// only, capped, the oldest sighting dropped first.

export interface PrSighting {
  state: PrState | null;
  // ISO time the poll read it.
  at: string;
  // With a state: ISO time a poll first read its head, kept while the head stays the same (a
  // `checks` wait on a head with no CI ends after a grace from here, pr-wait-met.ts). Only what
  // this daemon read: a head pushed before it first looked counts from that look.
  headSince?: string;
  // With a null state: GitHub answered null for another reason than that the PR does not exist,
  // and this is the error type it gave (`FORBIDDEN` behind SSO, say). The PR stays watched.
  refused?: string;
}

export interface PrKnown {
  see: (ref: PrRef, state: PrState | null, at: string, refused?: string) => void;
  get: (ref: PrRef) => PrSighting | undefined;
}

const defaultCap = 500;

export const prKnown = (cap = defaultCap): PrKnown => {
  const sightings = new Map<string, PrSighting>();
  return {
    see: (ref, state, at, refused) => {
      const key = prPollerRef.key(ref);
      const last = sightings.get(key);
      // Re-inserted, so the map's order stays oldest sighting first.
      sightings.delete(key);
      if (state === null) {
        sightings.set(key, refused === undefined ? { state, at } : { state, at, refused });
      } else {
        const same = last?.state?.headSha === state.headSha ? last.headSince : undefined;
        sightings.set(key, { state, at, headSince: same ?? at });
      }
      for (const old of sightings.keys()) {
        if (sightings.size <= cap) break;
        sightings.delete(old);
      }
    },
    get: (ref) => sightings.get(prPollerRef.key(ref)),
  };
};
