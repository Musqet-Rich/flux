import type { KnownEntry } from '@flux/protocol';
import { entry, entryKinds, stamps } from '@flux/protocol';
import { DatabaseSync } from 'node:sqlite';

import type { LogStore } from '../src/log/log-store.ts';
import type { CommandEntry, LogReads } from '../src/session/log-reads.ts';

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

// The reads that the store does not have yet, by going through all of the file each time.
export const logReads = (file: string, store: LogStore): LogReads => {
  const hasResult = (id: string): boolean =>
    ofKind(entriesIn(file), 'command.result').some(({ body }) => body.id === id);
  return {
    hasResult,
    openCommands: () => {
      const firsts = new Map<string, CommandEntry>();
      for (const one of ofKind(entriesIn(file), 'command')) {
        if (!firsts.has(one.body.id) && !hasResult(one.body.id)) firsts.set(one.body.id, one);
      }
      return [...firsts.values()];
    },
    queue: (session) => {
      const order = ofKind(entriesIn(file), 'queue').map(({ body }) => body.id);
      return store
        .values('queue', session)
        .map(({ body }) => body)
        .filter(({ status }) => status === 'waiting' || status === 'held')
        .toSorted(
          (a, b) =>
            Number(b.mode === 'steer') - Number(a.mode === 'steer') ||
            order.indexOf(a.id) - order.indexOf(b.id),
        );
    },
  };
};
