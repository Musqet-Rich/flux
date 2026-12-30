import type { Entry, KnownEntry } from '@flux/protocol';
import { entryKinds } from '@flux/protocol';

const looked = new WeakMap<Entry, boolean>();

// `entryKinds.understands`, looked at once. An entry never changes, and a long chat asks this of each of its
// entries several times whenever a new one comes.
export const isKnown = (entry: Entry): entry is Entry & KnownEntry => {
  const before = looked.get(entry);
  if (before !== undefined) return before;
  const is = entryKinds.understands(entry);
  looked.set(entry, is);
  return is;
};
