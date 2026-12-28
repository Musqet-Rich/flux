import type { KnownEntry } from '@flux/protocol';
import { entry, entryKinds, stamps } from '@flux/protocol';
import { DatabaseSync } from 'node:sqlite';

type OfKind<K extends KnownEntry['kind']> = Extract<KnownEntry, { kind: K }>;

// All that a log file holds and 3.0 understands, in the order of the stamps.
export const entriesIn = (file: string): KnownEntry[] => {
  const db = new DatabaseSync(file, { readOnly: true });
  const rows = db.prepare('SELECT text FROM entries').all();
  db.close();
  return rows
    .map(({ text }) => entry.read(text))
    .flatMap((reading) => (reading.ok && reading.value.type === 'entry' ? [reading.value] : []))
    .filter((one) => entryKinds.understands(one))
    .toSorted((a, b) => stamps.inSession({ ...a, term: 0 }, { ...b, term: 0 }));
};

export const ofKind = <K extends KnownEntry['kind']>(
  entries: readonly KnownEntry[],
  kind: K,
): OfKind<K>[] => entries.filter((one): one is OfKind<K> => one.kind === kind);
