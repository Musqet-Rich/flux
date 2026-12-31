import type { EntryKind } from '@flux/protocol';
import { DatabaseSync } from 'node:sqlite';

import type { LogStore } from '../log-store.ts';

// What the store keeps in memory, beside what the tables in the file say when all of them are read. Whatever is
// wrong there is a manager that is not woken, or a session that is taken for another.

const kinds = [
  'session.created',
  'session.deleted',
  'session.mark',
  'session.owner',
  'session.state',
] as const satisfies readonly EntryKind[];

const inForce = `SELECT text FROM d_in_force JOIN entries USING (log, seq) WHERE kind = ? ORDER BY key`;

const given = `
  SELECT r.id, r.part FROM d_in_force AS i JOIN d_reports AS r USING (log, seq)
  WHERE i.kind = 'queue' AND i.session IN (SELECT value FROM json_each(?)) AND r.part < 2`;

const reports = `
  SELECT f.session, f.term, f.stamp, f.log, f.seq, json_extract(i.key, '$[2]') AS id
  FROM d_in_force AS i JOIN d_facts AS f USING (log, seq)
  WHERE i.kind = 'report' AND i.session IS NOT NULL ORDER BY f.stamp, f.log, f.seq`;

const orders = `
  SELECT DISTINCT r.id FROM d_reports AS r JOIN d_about AS a USING (id)
  WHERE r.part = 2 AND r.session = ?1 AND a.ended = 2 AND r.id NOT IN (
    SELECT told.id FROM d_reports AS told JOIN d_in_force AS i USING (log, seq)
    WHERE told.part = 3 AND i.session = ?1
  )`;

type Row = Record<string, unknown>;

const isLater = (a: Row, b: Row): boolean => {
  const by = ['term', 'stamp', 'log', 'seq'].find((name) => a[name] !== b[name]);
  if (by === undefined) return false;
  const [one, other] = [a[by] as number, b[by] as number];
  return one > other;
};

// The ids of the reports of these sessions that none of these managers was given, as a person would find them.
const notGiven = (
  db: DatabaseSync,
  managers: readonly string[],
  sessions: readonly string[],
): unknown[] => {
  const named = db.prepare(given).all(JSON.stringify(managers));
  const all = db.prepare(reports).all();
  const names = new Set(named.map(({ id }) => id));
  const upTo = new Set(named.filter(({ part }) => part === 1).map(({ id }) => id));
  const ends = all.filter(({ id }) => upTo.has(id));
  return all
    .filter(({ session, id }) => sessions.includes(String(session)) && !names.has(id))
    .filter((one) => !ends.some((end) => end['session'] === one['session'] && isLater(end, one)))
    .map(({ id }) => id);
};

// The store leaves out one whose first end was a good one, or whose command does not count.
const cameToNothing = (store: LogStore, id: string): boolean => {
  const first = store.results(id).find(({ body }) => body.state !== 'started');
  return first !== undefined && first.body.state !== 'done' && store.command(id) !== undefined;
};

interface Team {
  // Whoever may be given reports.
  readonly managers: readonly string[];
  readonly sessions: readonly string[];
}

type Compare = (what: string, kept: readonly unknown[], read: readonly unknown[]) => void;

const compareManagers = (
  store: LogStore,
  db: DatabaseSync,
  { managers, sessions }: Team,
  compare: Compare,
): void => {
  const compareReports = (these: readonly [string, ...string[]]): void => {
    const [first, ...nor] = these;
    const waits = [...store.reportsNotGiven(first, sessions, nor).all()];
    compare(
      `reports for ${these.join(' or ')}`,
      waits.map(({ body }) => body.id),
      notGiven(db, these, sessions),
    );
  };
  for (const [at, manager] of managers.entries()) {
    compareReports([manager]);
    compareReports([manager, ...managers.slice(at + 1, at + 2)]);
    const kept = store.ordersNotTold(manager).map(({ command }) => command.body.id);
    const read = db.prepare(orders).all(manager);
    const ids = read.map(({ id }) => String(id)).filter((id) => cameToNothing(store, id));
    compare(`orders of ${manager}`, kept.toSorted(), ids.toSorted());
  }
};

// Where the two differ.
export const differsFromFile = (store: LogStore, file: string, team: Team): string[] => {
  const differs: string[] = [];
  const compare: Compare = (what, kept, read) => {
    const [ours, theirs] = [JSON.stringify(kept), JSON.stringify(read)];
    if (ours !== theirs) differs.push(`${what}: kept ${ours}, in the file ${theirs}`);
  };
  const db = new DatabaseSync(file, { readOnly: true });
  for (const kind of kinds) {
    const kept = store.values(kind).map(({ text }) => text);
    const read = db.prepare(inForce).all(kind);
    compare(
      kind,
      kept,
      read.map(({ text }) => text),
    );
  }
  compareManagers(store, db, team, compare);
  db.close();
  return differs;
};
