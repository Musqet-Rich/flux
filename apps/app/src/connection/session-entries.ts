import type { Entry, Hole, Place } from '@flux/protocol';
import { stamps } from '@flux/protocol';

const nameOf = ({ log, seq }: Place): string => `${log} ${String(seq)}`;

// What the app holds of one session: an unbroken stretch up to its end, in the order every box has
// it in (1-log, 2.2).
export interface SessionEntries {
  // The same list until something changes.
  list: () => readonly Entry[];
  // Whether there are more before the first one held.
  older: () => boolean;
  first: () => Place | undefined;
  // New ones, live or in a page. Each counts once, however often and in whatever order it comes.
  add: (entries: readonly (Entry | Hole)[]) => void;
  // A page that ends where the stretch begins.
  addBefore: (entries: readonly (Entry | Hole)[], older: boolean) => void;
}

export const sessionEntries = (page: readonly (Entry | Hole)[], more: boolean): SessionEntries => {
  let older = more;
  let list: Entry[] = [];
  const held = new Set<string>();

  const put = (entries: readonly (Entry | Hole)[], fits: (entry: Entry) => boolean): void => {
    const gone = new Set<string>();
    const fresh: Entry[] = [];
    for (const one of entries) {
      const name = nameOf(one);
      if (one.type === 'hole') {
        if (held.delete(name)) gone.add(name);
      } else if (!held.has(name) && fits(one)) {
        held.add(name);
        fresh.push(one);
      }
    }
    if (gone.size === 0 && fresh.length === 0) return;
    // `fresh` is looked at too: an entry and its hole may come together.
    list = [...list, ...fresh].filter((one) => !gone.has(nameOf(one))).toSorted(stamps.inSession);
  };

  put(page, () => true);
  return {
    list: () => list,
    older: () => older,
    first: () => list[0],
    // An entry copied late may belong before the stretch. Held now, it would hide that those
    // between are missing; it comes with its page.
    add: (entries) => {
      const [first] = list;
      put(entries, (entry) => !older || first === undefined || stamps.inSession(entry, first) > 0);
    },
    addBefore: (entries, still) => {
      older = still;
      put(entries, () => true);
    },
  };
};
