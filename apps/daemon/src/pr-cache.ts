import type { Baseline } from './pr-poller-baseline.ts';
import type { PrState } from './pr-poller-parse.ts';
import type { PrRef } from './pr-poller-ref.ts';
import { prPollerRef } from './pr-poller-ref.ts';
import type { PrWatchStore } from './pr-watch-store.ts';

// The poller's memory (ADR 0045 § 1, § 2): the watch list, each watched PR with the sessions
// that own it and each one's baseline, and the latest state fetched for it. Every change to the
// list or a baseline is written through to `pr_watch` (pr-watch-store.ts), which is what a
// restart rebuilds it from; the fetched state is memory only. A PR leaves the list with its last
// owner, and its state goes with it. An owner that only asked about a PR (the Flux PR tools)
// carries the time it last asked, so it can be let go of: after a while without asking, or past
// a cap on how many one session asks about (ADR 0045, follow-up). One that published it does not.

export interface PrCache {
  // Adds `session` as an owner unless it already is one; a baseline that has seen the merge is
  // not added at all. `asked` is when an owner that only asked about it asked; absent for one
  // that published it.
  watch: (session: string, ref: PrRef, baseline: Baseline, asked?: string) => void;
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
  // When an owner last asked about the PR: null for one that published it, undefined for none.
  asked: (ref: PrRef, session: string) => string | null | undefined;
  // An owner that asked again (`at`), or that published it (null, and it is kept from then on).
  // An owner that published it stays one that did.
  mark: (ref: PrRef, session: string, at: string | null) => void;
  // Lets go of every owner that last asked before `before` (an ISO time), but not one `pinned`
  // holds (a pending background wait, ADR 0058).
  expire: (before: string, pinned?: Pinned) => void;
  // Keeps `session` owning at most `max` PRs it only asked about, letting go of those it asked
  // about least lately, never `keep` (the one it is asking about now, though asked in the same
  // millisecond as another). One `pinned` holds is neither counted nor let go of.
  trim: (session: string, max: number, keep: PrRef, pinned?: Pinned) => void;
}

// Whether `session` must keep owning `ref` whenever it last asked: it has a background wait on it.
export type Pinned = (session: string, ref: PrRef) => boolean;

const unpinned: Pinned = () => false;

interface Entry {
  ref: PrRef;
  owners: Map<string, Baseline>;
  // The owners that only asked, and when each last asked.
  asked: Map<string, string>;
}

type Store = Pick<PrWatchStore, 'put' | 'drop'>;
type Release = (key: string, session: string) => void;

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
  const release: Release = (key, session) => {
    const entry = entries.get(key);
    if (entry?.owners.has(session) !== true) return;
    store.drop(session, entry.ref);
    entry.owners.delete(session);
    entry.asked.delete(session);
    if (entry.owners.size === 0) forget(key);
  };
  return { forget, release };
};

// Releases one owner, a row that will not drop logged and left for the next try.
const letGo = (release: Release, key: string, session: string): void => {
  try {
    release(key, session);
  } catch (error) {
    console.error(`flux daemon: PR poller: releasing ${session} from ${key}: ${String(error)}`);
  }
};

// The owners that only asked: refreshed, promoted, expired and capped.
const askers = (entries: Map<string, Entry>, store: Store, release: Release) => ({
  asked: (ref: PrRef, session: string): string | null | undefined => {
    const entry = entries.get(prPollerRef.key(ref));
    if (entry?.owners.has(session) !== true) return undefined;
    return entry.asked.get(session) ?? null;
  },
  mark: (ref: PrRef, session: string, at: string | null): void => {
    const entry = entries.get(prPollerRef.key(ref));
    const baseline = entry?.owners.get(session);
    if (entry === undefined || baseline === undefined || !entry.asked.has(session)) return;
    // A row that will not take it costs at most an early let-go after a restart: not worth failing
    // the question that asked again.
    try {
      store.put(session, entry.ref, baseline, at);
    } catch (error) {
      console.error(`flux daemon: PR poller: marking ${session}: ${String(error)}`);
    }
    if (at === null) entry.asked.delete(session);
    else entry.asked.set(session, at);
  },
  expire: (before: string, pinned = unpinned): void => {
    for (const [key, entry] of entries) {
      for (const [session, at] of entry.asked) {
        if (at < before && !pinned(session, entry.ref)) letGo(release, key, session);
      }
    }
  },
  trim: (session: string, max: number, keep: PrRef, pinned = unpinned): void => {
    const kept = prPollerRef.key(keep);
    const others = [...entries].flatMap(([key, entry]) => {
      const at = entry.asked.get(session);
      if (at === undefined || key === kept || pinned(session, entry.ref)) return [];
      return [{ key, at }];
    });
    const now = entries.get(kept);
    const counted = now?.asked.has(session) === true && !pinned(session, now.ref);
    const room = counted ? max - 1 : max;
    const oldest = others.toSorted((a, b) => a.at.localeCompare(b.at));
    for (const { key } of oldest.slice(0, Math.max(0, others.length - room))) {
      letGo(release, key, session);
    }
  },
});

export const prCache = (store: Store): PrCache => {
  const entries = new Map<string, Entry>();
  const states = new Map<string, PrState>();
  const { forget, release } = removers(entries, states, store);
  return {
    watch: (session, ref, baseline, asked) => {
      if (baseline.merged) return;
      const key = prPollerRef.key(ref);
      const entry = entries.get(key) ?? {
        ref,
        owners: new Map<string, Baseline>(),
        asked: new Map(),
      };
      if (entry.owners.has(session)) return;
      store.put(session, ref, baseline, asked ?? null);
      entry.owners.set(session, baseline);
      if (asked !== undefined) entry.asked.set(session, asked);
      entries.set(key, entry);
    },
    refs: () => [...entries.values()].map((entry) => entry.ref),
    owners: (ref) => [...(entries.get(prPollerRef.key(ref))?.owners ?? [])],
    setBaseline: (ref, session, baseline) => {
      const entry = entries.get(prPollerRef.key(ref));
      if (entry?.owners.has(session) !== true) return;
      entry.owners.set(session, baseline);
      store.put(session, entry.ref, baseline, entry.asked.get(session) ?? null);
    },
    release: (ref, session) => {
      release(prPollerRef.key(ref), session);
    },
    prune: (live) => {
      for (const [key, entry] of entries) {
        for (const session of entry.owners.keys()) {
          if (!live(session)) letGo(release, key, session);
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
    ...askers(entries, store, release),
  };
};
