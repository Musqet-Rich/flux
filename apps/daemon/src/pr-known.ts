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
}

export interface PrKnown {
  see: (ref: PrRef, state: PrState | null, at: string) => void;
  get: (ref: PrRef) => PrSighting | undefined;
}

const defaultCap = 500;

export const prKnown = (cap = defaultCap): PrKnown => {
  const sightings = new Map<string, PrSighting>();
  return {
    see: (ref, state, at) => {
      const key = prPollerRef.key(ref);
      // Re-inserted, so the map's order stays oldest sighting first.
      sightings.delete(key);
      sightings.set(key, { state, at });
      for (const old of sightings.keys()) {
        if (sightings.size <= cap) break;
        sightings.delete(old);
      }
    },
    get: (ref) => sightings.get(prPollerRef.key(ref)),
  };
};
