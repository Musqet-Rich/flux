import type { KnownEntry } from '@flux/protocol';
import { entryKinds } from '@flux/protocol';

import type { LogFile } from './log-file.ts';
import { stored } from './stored.ts';

// What is asked of every session that ever was, for nearly each question about a team. After some months these
// are thousands, and reading them holds up all of fluxd.
const kinds = new Set([
  'session.created',
  'session.deleted',
  'session.mark',
  'session.owner',
  'session.state',
]);

interface Kept {
  // By key, in the order of the keys.
  all: Map<string, KnownEntry>;
  // The keys that may have another version in force since, or none.
  readonly changed: Set<string>;
}

type Row = Record<string, unknown>;

const ofKind = `SELECT key, log, seq, text FROM d_in_force JOIN entries USING (log, seq)
  WHERE kind = ? ORDER BY key`;
const ofKey =
  'SELECT key, log, seq, text FROM d_in_force JOIN entries USING (log, seq) WHERE key = ?';

const inRows = (rows: readonly Row[]): (readonly [string, KnownEntry])[] =>
  rows.flatMap((row) => {
    const one = stored.sound(row);
    return entryKinds.understands(one) ? [[String(row['key']), one] as const] : [];
  });

// The versions in force of some kinds, in memory: read from the log once, and after that only what changed.
// Nobody may ask within a step that writes, as one that is undone would leave behind what it wrote.
export class KeptValues {
  readonly #file: LogFile;
  readonly #kept = new Map<string, Kept>();

  constructor(file: LogFile) {
    this.#file = file;
  }

  static has(kind: string): boolean {
    return kinds.has(kind);
  }

  // Another version of this value may be in force now.
  changed(kind: string, key: string): void {
    this.#kept.get(kind)?.changed.add(key);
  }

  // All of it is worked out anew.
  clear(): void {
    this.#kept.clear();
  }

  all(kind: string): KnownEntry[] {
    const kept = this.#kept.get(kind) ?? this.#read(kind);
    if (kept.changed.size > 0) this.#renew(kept);
    return [...kept.all.values()];
  }

  #read(kind: string): Kept {
    const kept = {
      all: new Map(inRows(this.#file.sql(ofKind).all(kind))),
      changed: new Set<string>(),
    };
    this.#kept.set(kind, kept);
    return kept;
  }

  #renew(kept: Kept): void {
    const isNew = [...kept.changed].some((key) => !kept.all.has(key));
    for (const key of kept.changed) {
      const [now] = inRows(this.#file.sql(ofKey).all(key));
      if (now) kept.all.set(...now);
      else kept.all.delete(key);
    }
    kept.changed.clear();
    // A new one stands last until then.
    if (isNew) {
      kept.all = new Map([...kept.all].toSorted(([a], [b]) => (a < b ? -1 : 1)));
    }
  }
}
