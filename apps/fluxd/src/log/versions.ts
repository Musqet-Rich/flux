import type { Entry, KnownEntry } from '@flux/protocol';
import { entry, entryKinds } from '@flux/protocol';

import type { LogFile } from './log-file.ts';

// The versions of each value, and which is in force (1-log, 2.3).
export interface Versions {
  // What it is a version of, or `null` if it is not a value.
  keyOf: (one: Entry) => string | null;
  // To be called when a version came that counts, or when one began or ceased to.
  choose: (key: string) => void;
  // The newest that counts of the value `next` is a version of. This box may not understand it, and
  // still has to carry its fields over.
  replacedBy: (next: Entry) => Entry | undefined;
  inForce: (kind: string, session: string | undefined) => KnownEntry[];
}

const newestFirst = 'ORDER BY term DESC, stamp DESC, log DESC, seq DESC LIMIT 1';

// Close enough to work out which value it is, even if the rest of it makes no sense to this box.
const hasKey = (one: Entry): one is Entry & KnownEntry =>
  entryKinds.has(one.kind) && typeof one.body === 'object' && one.body !== null;

const keyOf = (one: Entry): string | null =>
  hasKey(one) ? (entryKinds.valueKey(one) ?? null) : null;

// Nothing if it was damaged on the disk since.
const readRow = (row: Record<string, unknown> | undefined): Entry | undefined => {
  const reading = entry.read(row?.['text']);
  return reading.ok && reading.value.type === 'entry' ? reading.value : undefined;
};

export const versions = ({ sql }: LogFile): Versions => ({
  keyOf,

  choose: (key) => {
    sql('DELETE FROM d_in_force WHERE key = ?').run(key);
    sql(
      `INSERT INTO d_in_force SELECT key, kind, session, log, seq FROM d_facts
       WHERE key = ? AND counts = 1 AND understood = 1 ${newestFirst}`,
    ).run(key);
  },

  replacedBy: (next) => {
    const row = sql(
      `SELECT text FROM d_facts JOIN entries USING (log, seq)
       WHERE key = ? AND counts = 1 ${newestFirst}`,
    ).get(keyOf(next));
    return row && readRow(row);
  },

  inForce: (kind, session) =>
    sql(
      `SELECT text FROM d_in_force JOIN entries USING (log, seq)
       WHERE kind = ?1 AND (?2 IS NULL OR session = ?2) ORDER BY key`,
    )
      .all(kind, session ?? null)
      .map((row) => readRow(row))
      .filter((one) => one !== undefined)
      .filter((one) => entryKinds.understands(one)),
});
