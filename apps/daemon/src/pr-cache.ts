import type { Baseline } from './pr-poller-baseline.ts';
import type { PrState } from './pr-poller-parse.ts';
import type { PrRef } from './pr-poller-ref.ts';
import { prPollerRef } from './pr-poller-ref.ts';
import type { PrWatchStore } from './pr-watch-store.ts';

// The poller's memory (ADR 0045 § 1, § 2): the watch list, each watched PR with the sessions
// that own it and each one's baseline, and the latest state fetched for it. Every change to the
// list or a baseline is written through to `pr_watch` (pr-watch-store.ts), which is what a
// restart rebuilds it from; the fetched state is memory only. A PR leaves the list with its last
// owner, and its state goes with it.

export interface PrCache {
  // Adds `session` as an owner unless it already is one; a baseline that has seen the merge is
  // not added at all.
  watch: (session: string, ref: PrRef, baseline: Baseline) => void;
  refs: () => PrRef[];
  owners: (ref: PrRef) => [string, Baseline][];
  setBaseline: (ref: PrRef, session: string, baseline: Baseline) => void;
  // Removes one owner, and the PR with its last.
  release: (ref: PrRef, session: string) => void;
  // Removes every owner that `live` says has ended. One whose row will not drop is kept for the
  // next prune; the rest are still removed.
  prune: (live: (session: string) => boolean) => void;
  forget: (ref: PrRef) => void;
  state: (ref: PrRef) => PrState | undefined;
  put: (ref: PrRef, state: PrState) => void;
}

interface Entry {
  ref: PrRef;
  owners: Map<string, Baseline>;
}

type Store = Pick<PrWatchStore, 'put' | 'drop'>;

// Taking owners off, each one's row with it: one owner (and the PR with its last), or every owner.
const removers = (entries: Map<string, Entry>, states: Map<string, PrState>, store: Store) => {
  // The PR leaves memory even when a row will not drop: a row left behind is restored on the next
  // start and forgotten again there, while a PR left in memory would be polled for no one.
  const forget = (key: string): void => {
    const entry = entries.get(key);
    entries.delete(key);
    states.delete(key);
    if (entry !== undefined) {
      for (const session of entry.owners.keys()) store.drop(session, entry.ref);
    }
  };
  // The row goes first: an owner whose row will not drop stays, and the next prune tries again.
  const release = (key: string, session: string): void => {
    const entry = entries.get(key);
    if (entry?.owners.has(session) !== true) return;
    store.drop(session, entry.ref);
    entry.owners.delete(session);
    if (entry.owners.size === 0) forget(key);
  };
  return { forget, release };
};

export const prCache = (store: Store): PrCache => {
  const entries = new Map<string, Entry>();
  const states = new Map<string, PrState>();
  const { forget, release } = removers(entries, states, store);
  return {
    watch: (session, ref, baseline) => {
      if (baseline.merged) return;
      const key = prPollerRef.key(ref);
      const entry = entries.get(key) ?? { ref, owners: new Map<string, Baseline>() };
      if (entry.owners.has(session)) return;
      entry.owners.set(session, baseline);
      entries.set(key, entry);
      store.put(session, ref, baseline);
    },
    refs: () => [...entries.values()].map((entry) => entry.ref),
    owners: (ref) => [...(entries.get(prPollerRef.key(ref))?.owners ?? [])],
    setBaseline: (ref, session, baseline) => {
      const entry = entries.get(prPollerRef.key(ref));
      if (entry?.owners.has(session) !== true) return;
      entry.owners.set(session, baseline);
      store.put(session, entry.ref, baseline);
    },
    release: (ref, session) => {
      release(prPollerRef.key(ref), session);
    },
    prune: (live) => {
      for (const [key, entry] of entries) {
        for (const session of entry.owners.keys()) {
          if (live(session)) continue;
          try {
            release(key, session);
          } catch (error) {
            console.error(`flux daemon: PR poller: releasing ${session}: ${String(error)}`);
          }
        }
      }
    },
    forget: (ref) => {
      forget(prPollerRef.key(ref));
    },
    state: (ref) => states.get(prPollerRef.key(ref)),
    put: (ref, state) => {
      if (entries.has(prPollerRef.key(ref))) states.set(prPollerRef.key(ref), state);
    },
  };
};
