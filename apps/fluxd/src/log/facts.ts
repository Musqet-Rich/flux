import type { Entry, KnownEntry } from '@flux/protocol';
import { entry, entryKinds, ids } from '@flux/protocol';

import { commandBox } from './command-box.ts';
import { factTables } from './fact-tables.ts';
import type { Court } from './judge.ts';
import { judge } from './judge.ts';
import type { LogFile } from './log-file.ts';
import { owners } from './owners.ts';
import type { Versions } from './versions.ts';
import { versions } from './versions.ts';

// What is worked out from the entries: which count (1-log, 2.3), and which version of each value is
// in force. It depends on the entries alone, not on the order in which they came: an entry that
// changes how others count judges those again. So a rebuild gives what was there before.
export interface Facts extends Pick<Versions, 'replacedBy' | 'inForce'> {
  // To be called once for each entry, in the step that stores it.
  add: (added: Entry) => void;
  highestStamp: () => number;
  // Entries of known kinds that make no sense here, and stored ones that cannot be read any more.
  odd: () => { senseless: number; damaged: number };
  // Throws all of it away and works it out again, if another version of fluxd did it or if a box
  // that wrote some of it was not then what it is now.
  bringUpToDate: (version: string) => void;
}

interface Desk extends Court {
  versions: Versions;
}

type CommandEntry = Extract<KnownEntry, { kind: 'command' }>;

const bit = (yes: boolean): 0 | 1 => (yes ? 1 : 0);

// After something about the owners of a session became known.
const judgeSession = ({ file, box, isFull, owned, versions: values }: Desk, session: string) => {
  const groups = file
    .sql(
      `SELECT term, log, min(stamp) AS stamp FROM d_facts
       WHERE session = ? AND owned = 1 GROUP BY term, log`,
    )
    .all(session);
  const keys = new Set<string>();
  for (const row of groups) {
    const [term, log] = [Number(row['term']), String(row['log'])];
    const writer = ids.boxOf(log);
    const upTo = owned.countsUpTo(session, term, log, Number(row['stamp']));
    const changed = file
      .sql(
        `UPDATE d_facts SET counts = seq <= ?1, raises = ?2 OR (?3 AND seq <= ?1)
         WHERE session = ?4 AND owned = 1 AND term = ?5 AND log = ?6 AND counts <> (seq <= ?1)
         RETURNING key`,
      )
      .all(upTo, bit(writer === box), bit(isFull(writer)), session, term, log);
    for (const { key } of changed) if (typeof key === 'string') keys.add(key);
  }
  for (const key of keys) values.choose(key);
};

const addCommand = (file: LogFile, { stamp, log, seq, body }: CommandEntry): void => {
  file
    .sql('INSERT INTO d_commands VALUES (?, ?, ?, ?, ?)')
    .run(body.id, stamp, log, seq, ids.boxOf(body.to));
  // Its results may have come first.
  file
    .sql('UPDATE d_facts SET counts = substr(log, 1, 22) = ? WHERE command = ?')
    .run(commandBox(file, body.id) ?? null, body.id);
};

const add = (desk: Desk, one: Entry): void => {
  const { file, isFull, owned, versions: values } = desk;
  const { log, seq, stamp, kind, term = 0 } = one;
  const key = values.keyOf(one);
  const is = judge(desk, one, key !== null);
  const isFirst = file.sql('SELECT 1 FROM d_facts WHERE log = ? LIMIT 1').get(log) === undefined;
  file
    .sql(
      `INSERT INTO d_facts (log, seq, stamp, term, session, kind, key, known, understood, owned,
         counts, raises, chat, message, command) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      log,
      seq,
      stamp,
      term,
      is.session,
      kind,
      key,
      ...[entryKinds.has(kind), is.understood, is.onlyOwner].map((yes) => bit(yes)),
      ...[is.counts, is.raises, is.chat, is.message].map((yes) => bit(yes)),
      is.command,
    );
  if (isFirst) {
    const writer = ids.boxOf(log);
    file.sql('INSERT OR IGNORE INTO d_writers VALUES (?, ?)').run(writer, bit(isFull(writer)));
    for (const session of owned.cutOffIn(log)) judgeSession(desk, session);
  }
  if (!is.counts || !entryKinds.understands(one)) return;
  if (key !== null) values.choose(key);
  if (one.kind === 'command') addCommand(file, one);
  if (one.kind === 'session.owner') {
    owned.add(one);
    if (one.session !== undefined) judgeSession(desk, one.session);
  }
};

const isUpToDate = ({ file: { sql }, isFull }: Desk, version: string): boolean =>
  sql("SELECT 1 FROM sqlite_schema WHERE name = 'd_made_by'").get() !== undefined &&
  sql('SELECT version FROM d_made_by').get()?.['version'] === version &&
  sql('SELECT box, is_full FROM d_writers')
    .all()
    .every((row) => bit(isFull(String(row['box']))) === row['is_full']);

const rebuild = (desk: Desk, version: string): void => {
  const { db, sql } = desk.file;
  // By name, as another version of fluxd may have had other tables.
  const old = sql(
    "SELECT name FROM sqlite_schema WHERE type = 'table' AND name LIKE 'd!_%' ESCAPE '!'",
  ).all();
  // One for searching takes tables of its own with it, which are in the list too.
  for (const { name } of old) db.exec(`DROP TABLE IF EXISTS "${String(name)}"`);
  db.exec(factTables);
  for (const row of sql('SELECT log, seq, text FROM entries ORDER BY log, seq').iterate()) {
    const reading = entry.read(row['text']);
    const { log = null, seq = null } = row;
    if (!reading.ok || reading.value.log !== log || reading.value.seq !== seq) {
      // Damaged on the disk. It is left out, and nothing else.
      sql('INSERT INTO d_damaged VALUES (?, ?)').run(log, seq);
    } else if (reading.value.type === 'entry') {
      add(desk, reading.value);
    }
  }
  sql('INSERT INTO d_made_by VALUES (?)').run(version);
};

const count = ({ sql }: LogFile, from: string): number =>
  Number(sql(`SELECT count(*) AS n FROM ${from}`).get()?.['n']);

export const facts = (file: LogFile, box: string, isFull: (box: string) => boolean): Facts => {
  const values = versions(file);
  const desk: Desk = { file, box, isFull, owned: owners(file), versions: values };
  return {
    replacedBy: values.replacedBy,
    inForce: values.inForce,
    add: (one) => {
      add(desk, one);
    },
    highestStamp: () => {
      const row = file.sql('SELECT max(stamp) AS stamp FROM d_facts WHERE raises = 1').get();
      return Number(row?.['stamp'] ?? 0);
    },
    odd: () => ({
      senseless: count(file, 'd_facts WHERE known = 1 AND understood = 0'),
      damaged: count(file, 'd_damaged'),
    }),
    bringUpToDate: (version) => {
      if (!isUpToDate(desk, version)) {
        file.inOneStep(() => {
          rebuild(desk, version);
        });
      }
    },
  };
};
