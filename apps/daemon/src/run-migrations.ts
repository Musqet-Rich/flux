import { fluxEvent } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import { lastReport } from './attention/last-report.ts';

// Ordered, idempotent database migrations, run once at boot after the schema exists and before
// anything reads the event log (open-database.ts). The daemon self-updates (ADR 0021/0022): the
// one SQLite file (ADR 0006) survives across code swaps, so a change to a persisted shape needs a
// migration here, not a crash on the next read.
//
// Version tracking is `PRAGMA user_version` — a signed integer in the SQLite file header — rather
// than a `migrations` table: the daemon owns its one file and single-writes it, the migration set
// is a short append-only list, and there is nothing to query about applied-at times, so the header
// int is the whole state. `up` runs only when the stored version is below the migration's; the set
// advances the version to the latest only after every `up` has succeeded, so a crash mid-set leaves
// the version behind and the whole set re-runs on the next boot (each `up` must be a no-op on rows
// it has already migrated). Extend by appending a migration with the next version number.

interface Migration {
  version: number;
  name: string;
  up: (db: DatabaseSync) => void;
}

// 001: PR #50 renamed the persisted `session.created` field `agent` to `harness`. A row written
// before then has `agent` and no `harness`, so it fails `fluxEvent.is()` on read and throws
// `stored event N is invalid` (create-event-log.ts). Rewrite the JSON payload in place; the
// `$.agent IS NOT NULL` guard makes it a no-op on rows that already carry `harness`.
//
// 002: the `opener` column (ADR 0042 § 9) records which manager opened each session, so a plain
// manager may answer only the asks of sessions it opened. A session opened before the column has
// none, so it is found from the `manager.acted` `open` event the manager tools have always
// appended to the new session's own log (ADR 0025 § 4). Only rows with no opener are touched, and
// a session no manager opened stays NULL, so a re-run changes nothing.
//
// 003: each session's last report (ADR 0046 § 2) is folded from events as they are logged, so a
// session that last reported before the columns existed listed none until it reported again
// (#232). Its newest top-level `notify` or `ask` is folded the same way (attention/last-report.ts
// `of`). Only rows with no report are touched; a session that never reported stays NULL.
//
// 004: the `report: each | batch` modes are gone (ADR 0063 § 5.1: a report's typed fields alone
// decide a wake), so their state goes too: the `report_defaults` table, `report_sends.report` and
// `.batch`, and `inbox.batch`. Each column is dropped only while it is there, so a re-run, or a
// database created after the change, is left as it is. `report_sends` keeps each send's manager.
//
// 005: `flux_ask` is gone (ADR 0063 § 2), so the operator's switch for it (ADR 0050) goes too: its
// own `settings` row, `ask_tool`, is deleted. Every other setting is in rows of its own, so none
// is touched, and a re-run finds nothing to delete.
//
// 006: with `flux_ask` gone nothing makes an `ask` inbox entry (ADR 0042 § 9's), but an older
// box's inbox may still hold an open one, which no answer would now settle. Each is dropped, as a
// start used to drop them. The `ask_id` column stays, unread. Only open `ask` rows are touched, so
// a re-run changes nothing; an inbox without those columns (none yet) is left alone.
const parsed = (text: string): unknown => {
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch {
    return undefined;
  }
};

const backfillLastReports = (db: DatabaseSync): void => {
  const rows = db
    .prepare(
      `SELECT e.session, e.seq, e.ts, e.type, e.payload FROM sessions s JOIN events e
        ON e.session = s.session AND e.seq = (
          SELECT MAX(seq) FROM events WHERE session = s.session AND parent IS NULL
            AND type IN ('notify', 'ask'))
        WHERE s.report_kind IS NULL`,
    )
    .all();
  const write = db.prepare(
    `UPDATE sessions SET report_kind = ?, report_summary = ?, report_seq = ?, report_at = ?
      WHERE session = ?`,
  );
  for (const row of rows) {
    // A payload that does not parse or fails its guard is left alone, as the log's read rejects it.
    const payload = parsed(String(row['payload']));
    const event: unknown = { ...row, payload };
    if (!fluxEvent.is(event) || !fluxEvent.isKnown(event)) continue;
    const report = lastReport.of(event);
    if (report !== null) write.run(report.kind, report.summary, event.seq, event.ts, event.session);
  }
};

const dropColumn = (db: DatabaseSync, table: string, column: string): void => {
  const present = db
    .prepare('SELECT name FROM pragma_table_info(?) WHERE name = ?')
    .get(table, column);
  if (present !== undefined) db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
};

const dropReportModes = (db: DatabaseSync): void => {
  db.exec('DROP TABLE IF EXISTS report_defaults');
  dropColumn(db, 'report_sends', 'report');
  dropColumn(db, 'report_sends', 'batch');
  dropColumn(db, 'inbox', 'batch');
};

const hasColumns = (db: DatabaseSync, table: string, columns: readonly string[]): boolean =>
  columns.every(
    (column) =>
      db.prepare('SELECT name FROM pragma_table_info(?) WHERE name = ?').get(table, column) !==
      undefined,
  );

const dropOpenAsks = (db: DatabaseSync): void => {
  if (!hasColumns(db, 'inbox', ['kind', 'state', 'updated_at'])) return;
  db.exec(
    `UPDATE inbox SET state = 'dropped', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE kind = 'ask' AND state IN ('queued', 'in_flight')`,
  );
};

const migrations: readonly Migration[] = [
  {
    version: 1,
    name: 'session.created: agent -> harness',
    up: (db) => {
      db.exec(
        "UPDATE events SET payload = json_remove(json_set(payload, '$.harness', json_extract(payload, '$.agent')), '$.agent') WHERE type = 'session.created' AND json_extract(payload, '$.agent') IS NOT NULL",
      );
    },
  },
  {
    version: 2,
    name: 'sessions.opener from manager.acted open events',
    up: (db) => {
      db.exec(
        "UPDATE sessions SET opener = (SELECT json_extract(e.payload, '$.actor') FROM events e WHERE e.session = sessions.session AND e.type = 'manager.acted' AND json_extract(e.payload, '$.action') = 'open' AND json_extract(e.payload, '$.target') = sessions.session ORDER BY e.seq LIMIT 1) WHERE opener IS NULL",
      );
    },
  },
  {
    version: 3,
    name: 'sessions.report_* from the newest notify or ask',
    up: backfillLastReports,
  },
  {
    version: 4,
    name: 'drop the report modes',
    up: dropReportModes,
  },
  {
    version: 5,
    name: 'drop the ask-tool switch',
    up: (db) => {
      db.prepare('DELETE FROM settings WHERE key = ?').run('ask_tool');
    },
  },
  {
    version: 6,
    name: 'drop open ask inbox entries',
    up: dropOpenAsks,
  },
];

const latestVersion = migrations.reduce((max, m) => (m.version > max ? m.version : max), 0);

const currentVersion = (db: DatabaseSync): number => {
  const row = db.prepare('PRAGMA user_version').get();
  const value = row === undefined ? 0 : row['user_version'];
  return typeof value === 'number' ? value : 0;
};

export const runMigrations = (db: DatabaseSync): void => {
  const from = currentVersion(db);
  for (const migration of migrations) {
    if (migration.version > from) migration.up(db);
  }
  if (latestVersion > from) db.exec(`PRAGMA user_version = ${latestVersion}`);
};
