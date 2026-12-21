import type { PrState } from './pr-poller-parse.ts';
import type { PrRef } from './pr-poller-ref.ts';
import { prPollerRef } from './pr-poller-ref.ts';

// What the poller last read from GitHub about each PR, and when, for flux_pr (ADR 0063 § 7).
// Unlike the cache's state it outlives the watch: the poll that sees a merge also releases the PR,
// and an agent woken by that merge must still read it. A
// null state is GitHub saying the PR does not exist, or that this login cannot see it. Memory
// only, capped, the oldest sighting dropped first.

export interface PrSighting {
  state: PrState | null;
  // ISO time the poll read it.
  at: string;
  // With a null state: GitHub answered null for another reason than that the PR does not exist,
  // and this is the error type it gave (`FORBIDDEN` behind SSO, say). The PR stays watched.
  refused?: string;
}

export interface PrKnown {
  // `refused`: with a null state, the error type GitHub gave.
  see: (ref: PrRef, state: PrState | null, at: string, refused?: string) => void;
  get: (ref: PrRef) => PrSighting | undefined;
}

const defaultCap = 500;

export const prKnown = (cap = defaultCap): PrKnown => {
  const sightings = new Map<string, PrSighting>();
  return {
    see: (ref, state, at, refused) => {
      const key = prPollerRef.key(ref);
      // Re-inserted, so the map's order stays oldest sighting first.
      sightings.delete(key);
      sightings.set(
        key,
        state !== null || refused === undefined ? { state, at } : { state, at, refused },
      );
      for (const old of sightings.keys()) {
        if (sightings.size <= cap) break;
        sightings.delete(old);
      }
    },
    get: (ref) => sightings.get(prPollerRef.key(ref)),
  };
};
