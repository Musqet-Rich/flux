import type { Entry, KnownEntry } from '@flux/protocol';
import { entryKinds, ids } from '@flux/protocol';

import type { About, Place } from './about.ts';
import { about } from './about.ts';
import { commandBox } from './command-box.ts';
import { damage } from './damage.ts';
import { factTables } from './fact-tables.ts';
import type { Court } from './judge.ts';
import { judge } from './judge.ts';
import type { LogFile } from './log-file.ts';
import { owners } from './owners.ts';
import { stored } from './stored.ts';
import type { Versions } from './versions.ts';
import { versions } from './versions.ts';

// What may read differently than before.
export interface Change {
  sessions: Set<string>;
  // Of the entries that came.
  kinds: Set<string>;
  // That have more entries than before.
  logs: Set<string>;
  // Entries that were damaged and are good again. They may be far below the last of their log.
  mended: Place[];
  // The ids of the commands that came, and of those that came a step further. An entry of them does not say
  // which session it is about.
  commands: Set<string>;
  // The names of the settings that came.
  settings: Set<string>;
  // One of these came and does not say which: it makes no sense here, or its id was there already.
  isUnclear: boolean;
}

const noChange = (): Change => ({
  sessions: new Set(),
  kinds: new Set(),
  logs: new Set(),
  mended: [],
  commands: new Set(),
  settings: new Set(),
  isUnclear: false,
});

// What is worked out from the entries: which count (1-log, 2.3), and which version of each value is
// in force. It depends on the entries alone, not on the order in which they came: an entry that
// changes how others count judges those again. So a rebuild gives what was there before.
export interface Facts extends Pick<Versions, 'replacedBy' | 'inForce'> {
  about: About['of'];
  // See `namedReports` and `namedOrders`.
  notGiven: About['notGiven'];
  notTold: About['notTold'];
  // To be called once for each entry, in the step that stores it.
  add: (added: Entry) => void;
  // To be called in the step that turned these entries into holes: all of a deleted session, and what
  // is about it.
  forget: (session: string, places: readonly Place[]) => void;
  // To be called in the step that put a good copy in the place of a damaged entry, before `rebuild`.
  mended: (place: Place) => void;
  highestStamp: () => number;
  // Entries of known kinds that make no sense here, stored ones that cannot be read any more, and
  // those of them that were given up, as nobody has them.
  odd: () => { senseless: number; damaged: number; lost: number };
  // Throws all of it away and works it out again, if another version of fluxd did it, if its tables are
  // not those of this one, or if a box that wrote some of it was not then what it is now.
  bringUpToDate: (version: string) => void;
  // The same whatever was there, for a step that is already open.
  rebuild: (version: string) => void;
  // The clock of a box is not what it was taken for, so when its sessions were active is not either.
  clockChanged: (box: string) => void;
  // The same as a step of its own, after an entry turned out to be damaged.
  leaveOutDamaged: (version: string) => void;
  // Since the last call. After a step that was undone it names what did not change too.
  changes: () => Change;
}

interface Desk extends Court {
  versions: Versions;
  about: About;
  changed: Change;
}

type CommandEntry = Extract<KnownEntry, { kind: 'command' }>;

const bit = (yes: boolean): 0 | 1 => (yes ? 1 : 0);

// After something about the owners of a session became known.
const judgeSession = (desk: Desk, session: string): void => {
  const { file, box, isFull, owned, changed, versions: values } = desk;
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
    const judged = file
      .sql(
        `UPDATE d_facts SET counts = seq <= ?1, raises = ?2 OR (?3 AND seq <= ?1)
         WHERE session = ?4 AND owned = 1 AND term = ?5 AND log = ?6 AND counts <> (seq <= ?1)
         RETURNING key`,
      )
      .all(upTo, bit(writer === box), bit(isFull(writer)), session, term, log);
    if (judged.length > 0) changed.sessions.add(session);
    for (const { key } of judged) if (typeof key === 'string') keys.add(key);
  }
  for (const key of keys) values.choose(key);
};

// After a command came, whose results may be here already, or when one or a result is gone. It goes
// over all results of the command, of which there may be thousands: never do it for each of them.
const judgeResults = (file: LogFile, id: string): void => {
  file
    .sql('UPDATE d_facts SET counts = substr(log, 1, 22) IS ? WHERE command = ?')
    .run(commandBox(file, id) ?? null, id);
  file
    .sql(
      `UPDATE d_commands SET ended = EXISTS (
         SELECT 1 FROM d_about AS a JOIN d_facts USING (log, seq)
         WHERE a.id = ?1 AND a.ended > 0 AND counts = 1
       ) WHERE id = ?1`,
    )
    .run(id);
};

const addCommand = (file: LogFile, { stamp, log, seq, body }: CommandEntry): void => {
  file
    .sql('INSERT INTO d_commands VALUES (?, ?, ?, ?, ?, ?)')
    .run(body.id, stamp, log, seq, ids.boxOf(body.to), 0);
  judgeResults(file, body.id);
};

// Gives the id of the command that the entry was, or was a result of.
const forgetCommand = (desk: Desk, place: Place): string | undefined => {
  const id = desk.about.forget(place);
  desk.file.sql('DELETE FROM d_commands WHERE log = ? AND seq = ?').run(place.log, place.seq);
  return id;
};

// What an entry that is of no session is about, for those who watch.
const nameOf = ({ file, changed }: Desk, one: Entry): void => {
  if (one.kind !== 'setting' && one.kind !== 'command' && one.kind !== 'command.result') return;
  if (!entryKinds.understands(one)) changed.isUnclear = true;
  else if (one.kind === 'setting') changed.settings.add(one.body.name);
  else if (one.kind === 'command' || one.kind === 'command.result') {
    const { id } = one.body;
    changed.commands.add(id);
    // The one that counted until now may be about another session.
    if (one.kind === 'command' && commandBox(file, id) !== undefined) changed.isUnclear = true;
  }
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
         counts, raises, chat, message, command, waits)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      is.waits,
    );
  desk.changed.kinds.add(kind);
  desk.changed.logs.add(log);
  nameOf(desk, one);
  if (is.session !== null) desk.changed.sessions.add(is.session);
  if (isFirst) {
    const writer = ids.boxOf(log);
    file.sql('INSERT OR IGNORE INTO d_writers VALUES (?, ?)').run(writer, bit(isFull(writer)));
    for (const session of owned.cutOffIn(log)) judgeSession(desk, session);
  }
  if (entryKinds.understands(one)) {
    desk.about.add(one, key);
    if (one.kind === 'command.result' && is.counts && one.body.state !== 'started') {
      file.sql('UPDATE d_commands SET ended = 1 WHERE id = ?').run(one.body.id);
    }
  }
  if (!is.counts || !entryKinds.understands(one)) return;
  if (key !== null) values.choose(key);
  if (one.kind === 'command') addCommand(file, one);
  if (one.kind === 'session.owner') {
    owned.add(one);
    if (one.session !== undefined) judgeSession(desk, one.session);
  }
};

const beginning = ({ sql }: LogFile, log: string): unknown =>
  sql('SELECT seq FROM d_facts WHERE log = ? ORDER BY seq LIMIT 1').get(log)?.['seq'];

const forget = (desk: Desk, session: string, places: readonly Place[]): void => {
  const { file, owned, versions: values } = desk;
  const { sql } = file;
  desk.changed.sessions.add(session);
  const begins = new Map(
    [...new Set(places.map(({ log }) => log))].map((log) => [log, beginning(file, log)]),
  );
  const keys = new Set<string>();
  const commands = new Set<string>();
  for (const { log, seq } of places) {
    const row = sql('DELETE FROM d_facts WHERE log = ? AND seq = ? RETURNING key').get(log, seq);
    if (typeof row?.['key'] === 'string') keys.add(row['key']);
    const id = forgetCommand(desk, { log, seq });
    if (id !== undefined) commands.add(id);
  }
  for (const id of commands) judgeResults(file, id);
  sql('DELETE FROM d_owners WHERE session = ?').run(session);
  for (const key of keys) values.choose(key);

  // Which log of a box is the older one is told by how each begins, for every session.
  const others = new Set([session]);
  for (const [log, before] of begins) {
    if (beginning(file, log) === before) continue;
    for (const one of owned.cutOffIn(log)) others.add(one);
    const inIt = sql('SELECT DISTINCT session FROM d_facts WHERE log = ? AND owned = 1').all(log);
    for (const row of inIt) others.add(String(row['session']));
  }
  for (const one of others) judgeSession(desk, one);

  for (const box of new Set(places.map(({ log }) => ids.boxOf(log)))) {
    // `/` is the sign after `.`, so this is every log of the box.
    sql(
      `DELETE FROM d_writers WHERE box = ?1
       AND NOT EXISTS (SELECT 1 FROM d_facts WHERE log > ?1 || '.' AND log < ?1 || '/')`,
    ).run(box);
  }
};

const isMadeBy = ({ file: { sql } }: Desk, version: string): boolean =>
  sql("SELECT 1 FROM sqlite_schema WHERE name = 'd_made_by'").get() !== undefined &&
  sql('SELECT version FROM d_made_by').get()?.['version'] === version;

// Two builds of one version may differ in their tables, as while a version is being made. SQLite keeps the
// words of each as they were given.
const hasOurTables = ({ file: { sql } }: Desk): boolean => {
  const rows = sql(
    'SELECT sql FROM temp.sqlite_schema UNION ALL SELECT sql FROM main.sqlite_schema',
  ).all();
  const there = new Set(rows.map((row) => row['sql']));
  return factTables.split(';').every((one) => one.trim() === '' || there.has(one.trim()));
};

const isUpToDate = (desk: Desk, version: string): boolean =>
  isMadeBy(desk, version) &&
  hasOurTables(desk) &&
  desk.file
    .sql('SELECT box, is_full FROM d_writers')
    .all()
    .every((row) => bit(desk.isFull(String(row['box']))) === row['is_full']);

// It may not come back, as if its writer is a limited member now.
const nameSessions = ({ file: { sql }, changed }: Desk): void => {
  const rows = sql('SELECT DISTINCT session FROM d_facts WHERE session IS NOT NULL').all();
  for (const { session } of rows) changed.sessions.add(String(session));
};

const nameSessionsOf = ({ file: { sql }, changed }: Desk, writer: string): void => {
  // `/` is the sign after `.`, so this is every log of the box.
  const rows = sql(
    `SELECT DISTINCT session FROM d_facts
     WHERE log > ?1 || '.' AND log < ?1 || '/' AND session IS NOT NULL`,
  ).all(writer);
  for (const { session } of rows) changed.sessions.add(String(session));
};

// By name, as another version of fluxd may have had other tables.
const dropTables = ({ db, sql }: LogFile, schema: 'main' | 'temp'): void => {
  const old = sql(
    `SELECT name FROM ${schema}.sqlite_schema WHERE type = 'table' AND name LIKE 'd!_%' ESCAPE '!'`,
  ).all();
  // One for searching takes tables of its own with it, which are in the list too.
  for (const { name } of old) db.exec(`DROP TABLE IF EXISTS ${schema}."${String(name)}"`);
};

// In memory, a table goes before the one of the same name in the file.
const rebuild = (desk: Desk, version: string, where: 'file' | 'memory' = 'file'): void => {
  const { db, sql } = desk.file;
  // Another version may have had other tables, and then nobody listens yet.
  if (isMadeBy(desk, version)) nameSessions(desk);
  desk.versions.clear();
  desk.about.clear();
  dropTables(desk.file, 'temp');
  if (where === 'file') dropTables(desk.file, 'main');
  db.exec(
    where === 'file' ? factTables : factTables.replaceAll('CREATE TABLE', 'CREATE TEMP TABLE'),
  );
  for (const row of sql('SELECT log, seq, text FROM entries ORDER BY log, seq').iterate()) {
    const value = stored.read(row);
    if (value === undefined) {
      // Damaged on the disk. It is left out, and nothing else.
      damage(desk.file).mark({ log: String(row['log']), seq: Number(row['seq']) });
    } else if (value.type === 'entry') {
      add(desk, value);
    }
  }
  sql('INSERT INTO d_made_by VALUES (?)').run(version);
};

const workOut = (desk: Desk, version: string): void => {
  desk.file.workOut((where) => {
    rebuild(desk, version, where);
  });
};

const count = ({ sql }: LogFile, from: string): number =>
  Number(sql(`SELECT count(*) AS n FROM ${from}`).get()?.['n']);

const odd = (file: LogFile): ReturnType<Facts['odd']> => ({
  senseless: count(file, 'd_facts WHERE known = 1 AND understood = 0'),
  damaged: count(file, 'd_damaged'),
  lost: count(file, 'lost'),
});

const highestStamp = ({ sql }: LogFile): number => {
  const row = sql('SELECT max(stamp) AS stamp FROM d_facts WHERE raises = 1').get();
  return Number(row?.['stamp'] ?? 0);
};

export const facts = (file: LogFile, box: string, isFull: (box: string) => boolean): Facts => {
  const known = about(file);
  const values = versions(file, known.chosen);
  const desk: Desk = {
    file,
    box,
    isFull,
    owned: owners(file),
    versions: values,
    about: known,
    changed: noChange(),
  };
  return {
    replacedBy: values.replacedBy,
    inForce: values.inForce,
    about: known.of,
    notGiven: known.notGiven,
    notTold: known.notTold,
    add: (one) => {
      add(desk, one);
    },
    forget: (session, places) => {
      forget(desk, session, places);
    },
    mended: ({ log, seq }) => {
      desk.changed.mended.push({ log, seq });
    },
    rebuild: (version) => {
      rebuild(desk, version);
    },
    clockChanged: (writer) => {
      nameSessionsOf(desk, writer);
    },
    leaveOutDamaged: (version) => {
      workOut(desk, version);
    },
    changes: () => {
      const { changed } = desk;
      desk.changed = noChange();
      return changed;
    },
    highestStamp: () => highestStamp(file),
    odd: () => odd(file),
    bringUpToDate: (version) => {
      if (!isUpToDate(desk, version)) workOut(desk, version);
    },
  };
};
