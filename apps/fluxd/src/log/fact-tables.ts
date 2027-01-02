// The tables of what is worked out from the entries. Each name starts with `d_`, for `log-file`.
//
// - `session`: NULL also if a limited member had no business there, so no page shows it.
// - `term`: 0 if there is none.
// - `key`: what it is a version of, NULL if it is not a value.
// - `owned`: only the owner of its term may write it.
// - `raises`: later stamps have to be higher.
// - `chat`: shown in the session in its place, whether or not it counts.
// - `message`: one of the messages that a page is so many of.
// - `command`: of a result that a limited member gave, the command.
// - `waits`: 1 for a message that waits in the queue or is held, 2 for one that is only to be known.
// - `session` in `d_reports`: of the report itself, or the manager that an order is of. NULL for an item
//   of a queue that names a report as given.
// - `part`: 0 for a report and for an item that names it, 1 if the earlier ones of its session are given with
//   it. 2 for an order that its manager gave, and 3 for one that an item given to that manager names.
// - `ended`: of a result, 0 for `started`, 1 for `done`, and 2 if it came to nothing; of a command, 1 if it
//   has one that is not `started` and counts.
//
// SQLite keeps these words as they are, and its list of tables has to fit on the first page of the file.
// If it does not, it moves to any other page, and a log with that one damaged cannot be read at all. So
// they are written without the line breaks, and without `NOT NULL` where the primary key says it already,
// and with `INT`, which is the same as `INTEGER` in these. With the longer word a log that was mended, and has
// the table of `intake-table.ts` too, would not fit.
//
// A log is worked out anew if these words are not the ones it was made with. So whoever changes only what a
// column means has to change its words too, such as its name.
export const factTables = `
  CREATE TABLE d_facts (
    log TEXT, seq INT, stamp INT NOT NULL, term INT NOT NULL,
    session TEXT, kind TEXT NOT NULL, key TEXT, known INT NOT NULL,
    understood INT NOT NULL, owned INT NOT NULL, counts INT NOT NULL,
    raises INT NOT NULL, chat INT NOT NULL, message INT NOT NULL,
    command TEXT, waits INT NOT NULL,
    PRIMARY KEY (log, seq)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX d_facts_order ON d_facts (session, chat, term, stamp, log, seq)
    WHERE session IS NOT NULL;
  CREATE INDEX d_facts_messages ON d_facts (session, term, stamp, log, seq) WHERE message = 1;
  CREATE INDEX d_facts_places ON d_facts (session, log, seq) WHERE session IS NOT NULL;
  CREATE INDEX d_facts_versions ON d_facts (key, term, stamp, log, seq) WHERE key IS NOT NULL;
  CREATE INDEX d_facts_stamps ON d_facts (stamp) WHERE raises = 1;
  CREATE INDEX d_facts_senseless ON d_facts (log) WHERE known = 1 AND understood = 0;
  CREATE INDEX d_facts_results ON d_facts (command) WHERE command IS NOT NULL;
  CREATE TABLE d_in_force (
    key TEXT PRIMARY KEY, kind TEXT NOT NULL, session TEXT, log TEXT NOT NULL, seq INT NOT NULL,
    waits INT NOT NULL
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX d_in_force_kind ON d_in_force (kind, session);
  CREATE INDEX d_in_force_reports ON d_in_force (json_extract(key, '$[2]')) WHERE kind = 'report';
  CREATE INDEX d_in_force_waits ON d_in_force (session, waits) WHERE waits > 0;
  CREATE TABLE d_commands (
    id TEXT, stamp INT, log TEXT, seq INT,
    box TEXT NOT NULL, ended INT NOT NULL, PRIMARY KEY (id, stamp, log, seq)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX d_commands_open ON d_commands (id) WHERE ended = 0;
  CREATE TABLE d_writers (box TEXT PRIMARY KEY, is_full INT NOT NULL) STRICT, WITHOUT ROWID;
  CREATE TABLE d_about (
    log TEXT, seq INT, id TEXT NOT NULL, session TEXT,
    result INT NOT NULL, ended INT NOT NULL, PRIMARY KEY (log, seq)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX d_about_id ON d_about (id);
  CREATE INDEX d_about_session ON d_about (session) WHERE session IS NOT NULL;
  CREATE TABLE d_reports (
    log TEXT, seq INT, id TEXT, part INT, key TEXT, session TEXT,
    PRIMARY KEY (log, seq, id, part)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX d_reports_session ON d_reports (session, part, id, key);
  CREATE TABLE d_damaged (
    log TEXT, seq INT, PRIMARY KEY (log, seq)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE d_made_by (version TEXT NOT NULL) STRICT;
  CREATE TABLE d_owners (
    session TEXT, term INT, stamp INT, log TEXT,
    seq INT, box TEXT NOT NULL, cut_log TEXT NOT NULL, cut_seq INT NOT NULL,
    PRIMARY KEY (session, term, stamp, log, seq)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX d_owners_cut ON d_owners (cut_log, session);`
  .replaceAll(/\s+/gu, ' ')
  .replaceAll(/ ?([(),=]) ?/gu, '$1');
