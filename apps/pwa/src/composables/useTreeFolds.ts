import { reactive, watch } from 'vue';

import type { Store } from '../store/create-store.ts';
import type { TreeRow } from '../tree/tree-types.ts';

// The generals the operator folded in the session tree (ADR 0042 § 17), per daemon, and one map
// per store: the phone drawer's tree and the wide sidebar's are the same tree to the operator,
// so a fold made in one holds in the other, and the switch chord skips the same rows in both.
// With no daemon open there is nothing to fold. A general gone from its own daemon's list leaves
// no fold behind; leaving a daemon blanks the list with none open, which touches nothing; and a
// daemon no longer paired takes all its folds with it.

const byStore = new WeakMap<Store, Map<string, Set<string>>>();

const mapFor = (store: Store): Map<string, Set<string>> => {
  const known = byStore.get(store);
  if (known !== undefined) return known;
  const fresh = reactive(new Map<string, Set<string>>());
  byStore.set(store, fresh);
  return fresh;
};

export const useTreeFolds = (
  store: Store,
): { folded: () => Set<string>; fold: (row: TreeRow) => void } => {
  const foldedBy = mapFor(store);
  const folded = (): Set<string> => {
    const id = store.state.activeDaemon;
    if (id === null) return new Set();
    const known = foldedBy.get(id);
    if (known !== undefined) return known;
    foldedBy.set(id, new Set<string>());
    // The reactive copy, so later writes are tracked.
    return foldedBy.get(id) ?? new Set();
  };
  // A forced-open branch only drops its fold, so it does not collapse under the operator's
  // thumb once its needs-you clears.
  const fold = (row: TreeRow): void => {
    const session = row.session.session;
    const set = folded();
    if (!set.delete(session) && row.branch?.forced !== true) set.add(session);
  };
  watch(
    () => ({ id: store.state.activeDaemon, ids: store.state.sessions.map((s) => s.session) }),
    ({ id, ids }) => {
      if (id === null) return;
      const live = new Set(ids);
      const set = folded();
      for (const session of set) if (!live.has(session)) set.delete(session);
    },
  );
  watch(
    () => store.state.daemons.map((d) => d.id),
    (ids) => {
      const paired = new Set(ids);
      for (const id of foldedBy.keys()) if (!paired.has(id)) foldedBy.delete(id);
    },
  );
  return { folded, fold };
};
