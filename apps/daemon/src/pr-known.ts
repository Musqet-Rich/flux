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
  // With a state: ISO time the poll that read it began, when known. A read asked for before a
  // wait began may predate what the agent did just before waiting (a label that starts CI, a
  // re-run), so a `checks` or `clean` wait does not take its verdict (pr-control.ts).
  asked?: string;
  // With a state: this read's labels differ from the last read of the same head. CI a label
  // starts (an arming label) may not be listed yet in the read that first shows the label, so a
  // `checks` or `clean` wait does not take its verdict either.
  relabelled?: true;
  // With a null state: GitHub answered null for another reason than that the PR does not exist,
  // and this is the error type it gave (`FORBIDDEN` behind SSO, say). The PR stays watched.
  refused?: string;
}

// What else a poll knows of one read: GitHub's refusal for a null state, or when the poll began.
export interface Seen {
  refused?: string;
  asked?: string;
}

export interface PrKnown {
  see: (ref: PrRef, state: PrState | null, at: string, more?: Seen) => void;
  get: (ref: PrRef) => PrSighting | undefined;
}

const defaultCap = 500;

// A label set, order aside.
const labelsOf = (state: PrState): string => JSON.stringify(state.labels.toSorted());

export const prKnown = (cap = defaultCap): PrKnown => {
  const sightings = new Map<string, PrSighting>();
  return {
    see: (ref, state, at, more = {}) => {
      const { refused, asked } = more;
      const key = prPollerRef.key(ref);
      const last = sightings.get(key);
      // Re-inserted, so the map's order stays oldest sighting first.
      sightings.delete(key);
      if (state === null) {
        sightings.set(key, refused === undefined ? { state, at } : { state, at, refused });
      } else {
        const head = last?.state?.headSha === state.headSha ? last.state : undefined;
        const relabelled = head !== undefined && labelsOf(head) !== labelsOf(state);
        sightings.set(key, {
          state,
          at,
          headSince: (head === undefined ? undefined : last?.headSince) ?? at,
          ...(asked === undefined ? {} : { asked }),
          ...(relabelled ? { relabelled } : {}),
        });
      }
      for (const old of sightings.keys()) {
        if (sightings.size <= cap) break;
        sightings.delete(old);
      }
    },
    get: (ref) => sightings.get(prPollerRef.key(ref)),
  };
};
