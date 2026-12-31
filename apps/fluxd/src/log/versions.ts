import type { Entry, KnownEntry } from '@flux/protocol';
import { entryKinds } from '@flux/protocol';

import { KeptValues } from './kept-values.ts';
import type { LogFile } from './log-file.ts';
import type { Place } from './place.ts';
import { stored } from './stored.ts';

// The version in force of a value may be another now.
export interface Chosen {
  readonly kind: string;
  readonly session: string | null;
  // Where the version stands that was in force, and the one that is.
  readonly places: readonly Place[];
}

// The versions of each value, and which is in force (1-log, 2.3).
export interface Versions {
  // What it is a version of, or `null` if it is not a value.
  keyOf: (one: Entry) => string | null;
  // To be called when a version came that counts, or when one began or ceased to.
  choose: (key: string) => void;
  // The newest that counts of the value `next` is a version of. This box may not understand it, and
  // still has to carry its fields over.
  replacedBy: (next: Entry) => Entry | undefined;
  inForce: (kind: string, session?: string) => KnownEntry[];
  // To be called when all is worked out anew.
  clear: () => void;
}

const newestFirst = 'ORDER BY term DESC, stamp DESC, log DESC, seq DESC LIMIT 1';

// Close enough to work out which value it is, even if the rest of it makes no sense to this box.
const hasKey = (one: Entry): one is Entry & KnownEntry =>
  entryKinds.has(one.kind) && typeof one.body === 'object' && one.body !== null;

const keyOf = (one: Entry): string | null =>
  hasKey(one) ? (entryKinds.valueKey(one) ?? null) : null;

const inForceOf =
  'SELECT log, seq, text FROM d_in_force JOIN entries USING (log, seq) WHERE kind = ?';

const chosen = (rows: readonly Record<string, unknown>[]): Chosen | undefined => {
  const [first] = rows;
  if (!first) return undefined;
  const session = typeof first['session'] === 'string' ? first['session'] : null;
  const places = rows.map((row) => ({ log: String(row['log']), seq: Number(row['seq']) }));
  return { kind: String(first['kind']), session, places };
};

export const versions = (file: LogFile, onChosen: (one: Chosen) => void): Versions => {
  const { sql } = file;
  const kept = new KeptValues(file);
  return {
    keyOf,

    choose: (key) => {
      const before = sql(
        'DELETE FROM d_in_force WHERE key = ? RETURNING kind, session, log, seq',
      ).all(key);
      const now = sql(
        `INSERT INTO d_in_force SELECT key, kind, session, log, seq, waits FROM d_facts
         WHERE key = ? AND counts = 1 AND understood = 1 ${newestFirst}
         RETURNING kind, session, log, seq`,
      ).all(key);
      const one = chosen([...before, ...now]);
      if (!one) return;
      kept.changed(one.kind, key);
      onChosen(one);
    },

    replacedBy: (next) => {
      const row = sql(
        `SELECT log, seq, text FROM d_facts JOIN entries USING (log, seq)
         WHERE key = ? AND counts = 1 ${newestFirst}`,
      ).get(keyOf(next));
      return row && stored.sound(row);
    },

    // Two questions, as with "this session or any" SQLite would go through all of the kind for each session.
    inForce: (kind, session) => {
      if (session === undefined && KeptValues.has(kind)) return kept.all(kind);
      const rows =
        session === undefined
          ? sql(`${inForceOf} ORDER BY key`).all(kind)
          : sql(`${inForceOf} AND session = ? ORDER BY key`).all(kind, session);
      return rows.map((row) => stored.sound(row)).filter((one) => entryKinds.understands(one));
    },

    clear: () => {
      kept.clear();
    },
  };
};
