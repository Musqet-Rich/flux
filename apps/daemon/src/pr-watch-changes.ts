import type { PrRef } from './pr-poller-ref.ts';
import { prPollerRef } from './pr-poller-ref.ts';
import type { PrWatchStore } from './pr-watch-store.ts';

// The watch list's store, telling `changed` when a session starts or stops owning a PR: the tree
// rows' "waiting on PR" chip reads the `pr_watch` rows (attention-columns.ts, ADR 0063 § 7), so a
// subscription made or ended moves it. A baseline written again for an owner it already has, as
// every poll does, is not a change.

const keyOf = (session: string, ref: PrRef): string => `${session}\n${prPollerRef.key(ref)}`;

const watchChanges = (store: PrWatchStore, changed: () => void): PrWatchStore => {
  let owned: Set<string> | null = null;
  const known = (): Set<string> => {
    owned ??= new Set(store.all().map((row) => keyOf(row.session, row.ref)));
    return owned;
  };
  return {
    ...store,
    put: (session, ref, baseline, asked) => {
      const fresh = !known().has(keyOf(session, ref));
      store.put(session, ref, baseline, asked);
      known().add(keyOf(session, ref));
      if (fresh) changed();
    },
    drop: (session, ref) => {
      const had = known().delete(keyOf(session, ref));
      store.drop(session, ref);
      if (had) changed();
    },
  };
};

export const prWatchChanges: { wrap: typeof watchChanges } = {
  wrap: watchChanges,
};
