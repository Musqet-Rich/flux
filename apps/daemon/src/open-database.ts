import { DatabaseSync } from 'node:sqlite';

import { eventsReadSql } from './events-read-sql.ts';
import { prPollerSql } from './pr-poller-sql.ts';
import { runMigrations } from './run-migrations.ts';
import { spendSql } from './spend/spend-sql.ts';

// One SQLite file for everything the daemon persists (ADR 0006). The schema is applied on every
// open with IF NOT EXISTS, then columns a pre-release database lacks are added in place, then the
// ordered boot-time migrations run (run-migrations.ts) — so a persisted-shape change survives a
// self-update (ADR 0021/0022) instead of bricking the next read. This is the db-setup seam: the
// db comes back schema-current and migrated, before any store reads it.

const schema = `
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS events (
    session TEXT NOT NULL,
    seq INTEGER NOT NULL,
    ts TEXT NOT NULL,
    type TEXT NOT NULL,
    payload TEXT NOT NULL,
    parent TEXT,
    PRIMARY KEY (session, seq)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS sessions (
    session TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    repo TEXT NOT NULL,
    worktree TEXT NOT NULL,
    branch TEXT NOT NULL,
    base TEXT NOT NULL,
    agent TEXT NOT NULL,
    model TEXT,
    effort TEXT,
    role TEXT,
    tools TEXT,
    manager INTEGER,
    opener TEXT,
    agent_session_id TEXT,
    state TEXT NOT NULL,
    archived INTEGER NOT NULL DEFAULT 0,
    context_tokens INTEGER,
    context_held INTEGER,
    context_level TEXT,
    context_window INTEGER,
    context_notified TEXT,
    compacted_at TEXT,
    context_nudged TEXT,
    context_pushed TEXT,
    compacted_tokens INTEGER,
    context_rearm INTEGER,
    skip_nudge INTEGER,
    parent TEXT,
    chain INTEGER,
    down INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS box_keys (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    public_key BLOB NOT NULL,
    private_key BLOB NOT NULL,
    vapid_public BLOB,
    vapid_private BLOB
  );
  CREATE TABLE IF NOT EXISTS devices (
    device_id TEXT PRIMARY KEY,
    public_key BLOB NOT NULL UNIQUE,
    name TEXT NOT NULL,
    paired_at TEXT NOT NULL,
    last_seen_at TEXT
  );
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint TEXT PRIMARY KEY,
    subscription TEXT NOT NULL,
    device_id TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS comments (
    comment_id TEXT PRIMARY KEY,
    session TEXT NOT NULL,
    ref TEXT NOT NULL,
    text TEXT NOT NULL,
    sent_seq INTEGER
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS attachments (
    id TEXT PRIMARY KEY,
    session TEXT NOT NULL,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    hash TEXT NOT NULL,
    complete INTEGER NOT NULL DEFAULT 0,
    sent_seq INTEGER,
    offered INTEGER,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS attachments_session ON attachments (session);
  CREATE TABLE IF NOT EXISTS context_sequences (
    session TEXT PRIMARY KEY,
    phase TEXT NOT NULL,
    landed INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS held_writes (
    session TEXT NOT NULL,
    seq INTEGER NOT NULL,
    sender TEXT NOT NULL,
    kind TEXT NOT NULL,
    prompt TEXT NOT NULL,
    files TEXT NOT NULL,
    PRIMARY KEY (session, seq)
  );
  CREATE TABLE IF NOT EXISTS context_skips (
    session TEXT NOT NULL,
    from_seq INTEGER NOT NULL,
    to_seq INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS attachments_stale ON attachments (complete, created_at);
  -- The chain managers' inboxes (ADR 0042 § 7, routing/create-inbox-store.ts).
  CREATE TABLE IF NOT EXISTS inbox (
    manager TEXT NOT NULL,
    id TEXT NOT NULL,
    child TEXT NOT NULL,
    kind TEXT NOT NULL,
    state TEXT NOT NULL,
    waking INTEGER NOT NULL,
    text TEXT NOT NULL,
    history TEXT NOT NULL,
    supersedes TEXT NOT NULL,
    reply_seq INTEGER,
    ask_id TEXT,
    operator TEXT,
    operator_pushed INTEGER,
    stuck_exempt INTEGER,
    wake_seq INTEGER,
    failures INTEGER NOT NULL,
    arrived_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (manager, id)
  );
  CREATE INDEX IF NOT EXISTS inbox_ask ON inbox (ask_id) WHERE ask_id IS NOT NULL;
  -- How a chain manager wants a child reported (ADR 0042 § 6, chain-floor/create-report-store.ts):
  -- the default its open set, per manager, and the mode each of its sends carried, by the send's
  -- msg.user seq.
  CREATE TABLE IF NOT EXISTS report_defaults (
    manager TEXT NOT NULL,
    session TEXT NOT NULL,
    report TEXT NOT NULL,
    PRIMARY KEY (manager, session)
  );
  CREATE TABLE IF NOT EXISTS report_sends (
    session TEXT NOT NULL,
    seq INTEGER NOT NULL,
    manager TEXT NOT NULL,
    report TEXT NOT NULL,
    PRIMARY KEY (session, seq)
  );
  -- The § 6 counters (ADR 0042 § 14's evidence for a Haiku layer, attention/routing-counts.ts):
  -- one row per occurrence, so any window's rate can be read.
  CREATE TABLE IF NOT EXISTS routing_counts (
    counter TEXT NOT NULL,
    manager TEXT NOT NULL,
    child TEXT NOT NULL,
    at TEXT NOT NULL
  );
  -- What the router keeps per session across a restart (ADR 0042 §§ 5, 12, 19,
  -- routing/create-routing-marks.ts): a question routed and not yet answered (the repeat rule),
  -- and a manager turn's question that arms its operator note's one waking done.
  CREATE TABLE IF NOT EXISTS routing_marks (
    session TEXT PRIMARY KEY,
    question_pending INTEGER NOT NULL DEFAULT 0,
    done_armed INTEGER NOT NULL DEFAULT 0
  );
  -- A chain manager's auto-compact (ADR 0042 § 12, auto-compact/create-auto-compact.ts): its
  -- trigger, whether a failure left it uncapped, its last compaction's size, the due flag and the
  -- errored attempts in a row.
  CREATE TABLE IF NOT EXISTS auto_compact (
    session TEXT PRIMARY KEY,
    trigger_tokens INTEGER,
    uncapped INTEGER NOT NULL DEFAULT 0,
    post_tokens INTEGER,
    due INTEGER NOT NULL DEFAULT 0,
    errors INTEGER NOT NULL DEFAULT 0
  );
  -- Operator holds (ADR 0042 § 5, hold/create-hold-store.ts): send or interrupt, its start,
  -- when a send hold lapses (NULL while the operator's turn runs), the operator's last message to
  -- the session, and whether the 2-hour reminder went; hold_owed, the managers its end notes.
  CREATE TABLE IF NOT EXISTS operator_holds (
    session TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    ends_at INTEGER,
    message TEXT,
    reminded INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS hold_owed (
    session TEXT NOT NULL,
    manager TEXT NOT NULL,
    PRIMARY KEY (session, manager)
  );
  -- The PR poller's watch list (ADR 0045 § 5, pr-watch-store.ts): one row per watched PR
  -- (pr, its lowercased owner/name#number) and owning session, with that owner's baseline as
  -- JSON, so a restart picks up where the last daemon left off.
  CREATE TABLE IF NOT EXISTS pr_watch (
    session TEXT NOT NULL,
    pr TEXT NOT NULL,
    repo TEXT NOT NULL,
    number INTEGER NOT NULL,
    baseline TEXT NOT NULL,
    PRIMARY KEY (session, pr)
  );
  -- The sessions' background PR waits (ADR 0058 § 4, pr-wake-store.ts): one row per session and
  -- PR (pr, its lowercased owner/name#number), with what it waits for and since and until when
  -- (epoch ms), so a restart runs each again.
  CREATE TABLE IF NOT EXISTS pr_wake (
    session TEXT NOT NULL,
    pr TEXT NOT NULL,
    repo TEXT NOT NULL,
    number INTEGER NOT NULL,
    until TEXT NOT NULL,
    sha TEXT,
    started INTEGER NOT NULL,
    deadline INTEGER NOT NULL,
    PRIMARY KEY (session, pr)
  );
  -- The "needs you" pushes waiting on the operator (ADR 0060 § 2, push-pending-store.ts): one row
  -- per session and item seq, with its class, arrival, due time (epoch ms), step and the push
  -- itself as JSON, so a restart neither loses nor repeats one.
  CREATE TABLE IF NOT EXISTS push_pending (
    session TEXT NOT NULL,
    seq INTEGER NOT NULL,
    class TEXT NOT NULL,
    arrived INTEGER NOT NULL,
    due INTEGER NOT NULL,
    step TEXT NOT NULL,
    message TEXT NOT NULL,
    PRIMARY KEY (session, seq)
  );
  -- Each Claude account's latest usage windows (account/create-account-usage.ts), keyed by the
  -- account a session runs on, or by the session while it has none.
  CREATE TABLE IF NOT EXISTS account_usage (
    key TEXT NOT NULL,
    name TEXT NOT NULL,
    utilisation REAL NOT NULL,
    resets_at TEXT NOT NULL,
    PRIMARY KEY (key, name)
  );
  -- The Spend page's stop line per account (ADR 0063 § 11, spend/create-spend-store.ts): a
  -- display marker, a fraction of the weekly window, keyed as account_usage is.
  CREATE TABLE IF NOT EXISTS spend_stop_lines (
    key TEXT PRIMARY KEY,
    stop_line REAL NOT NULL
  );
  -- The box-wide deliveries pause after a restart (ADR 0042 § 12, delivery/restart-pause.ts): one
  -- row while paused, saying since when.
  CREATE TABLE IF NOT EXISTS deliveries_paused (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    since TEXT NOT NULL
  );
  -- The session whose own Write or Edit call last wrote each file in the shared folder
  -- (ADR 0063 § 9, shared/create-shared-writers.ts), keyed by the file's real absolute path.
  CREATE TABLE IF NOT EXISTS shared_writers (
    path TEXT PRIMARY KEY,
    session TEXT NOT NULL,
    ts TEXT NOT NULL
  );
`;

// Columns a pre-release database lacks, added in place so a box paired before them keeps working.
const addedColumns = [
  { table: 'devices', column: 'last_seen_at', type: 'TEXT' },
  { table: 'events', column: 'parent', type: 'TEXT' },
  { table: 'sessions', column: 'model', type: 'TEXT' },
  { table: 'sessions', column: 'effort', type: 'TEXT' },
  { table: 'sessions', column: 'role', type: 'TEXT' },
  { table: 'sessions', column: 'tools', type: 'TEXT' },
  { table: 'sessions', column: 'manager', type: 'INTEGER' },
  { table: 'sessions', column: 'head', type: 'TEXT' },
  { table: 'sessions', column: 'opener', type: 'TEXT' },
  { table: 'attachments', column: 'offered', type: 'INTEGER' },
  // Context size and what has been done about it (ADR 0042 § 20, create-context-tracker.ts).
  { table: 'sessions', column: 'context_tokens', type: 'INTEGER' },
  { table: 'sessions', column: 'context_held', type: 'INTEGER' },
  { table: 'sessions', column: 'context_level', type: 'TEXT' },
  { table: 'sessions', column: 'context_window', type: 'INTEGER' },
  { table: 'sessions', column: 'context_notified', type: 'TEXT' },
  { table: 'sessions', column: 'compacted_at', type: 'TEXT' },
  // The nudge before the next write, and its held writes (ADR 0042 § 20, create-held-store.ts).
  { table: 'sessions', column: 'context_nudged', type: 'TEXT' },
  { table: 'sessions', column: 'context_pushed', type: 'TEXT' },
  { table: 'sessions', column: 'compacted_tokens', type: 'INTEGER' },
  { table: 'sessions', column: 'context_rearm', type: 'INTEGER' },
  { table: 'sessions', column: 'skip_nudge', type: 'INTEGER' },
  // The manager tree (ADR 0042 § 1): the `chain` manager a session reports to, whether it is one,
  // and whether its agent is down (§ 10).
  { table: 'sessions', column: 'parent', type: 'TEXT' },
  { table: 'sessions', column: 'chain', type: 'INTEGER' },
  { table: 'sessions', column: 'down', type: 'INTEGER' },
  // The session meter (supervisor-meter.ts): 1 when on, NULL when off.
  { table: 'sessions', column: 'meter', type: 'INTEGER' },
  // The URL the session's Preview tab frames (ADR 0044, `sessions.setPreview`); NULL when unset.
  { table: 'sessions', column: 'preview_url', type: 'TEXT' },
  // Its span: the token count since it started (NULL reads as 0), and when and why it started
  // (`compaction` or `clear`), NULL until the first after these columns came.
  { table: 'sessions', column: 'meter_tokens', type: 'INTEGER' },
  { table: 'sessions', column: 'meter_since', type: 'TEXT' },
  { table: 'sessions', column: 'meter_from', type: 'TEXT' },
  // The other managers an inbox entry was copied to (ADR 0042 § 5), as a JSON array; NULL for none.
  { table: 'inbox', column: 'also', type: 'TEXT' },
  // § 22's idle lane, bits: 1 when the child was quiet as its turn ended, 2 when it got new work
  // while the entry was in flight (create-inbox-store.ts `unidle`); NULL for neither.
  { table: 'inbox', column: 'idle', type: 'INTEGER' },
  // § 6's digest flush (routing/digest-flush.ts): a `batch` digest entry's batch, the sender's
  // batch the child was tagged with; a general's progress entry, 1 waiting and 2 its flush due.
  { table: 'inbox', column: 'batch', type: 'INTEGER' },
  { table: 'inbox', column: 'progress', type: 'INTEGER' },
  // The batch a `batch` send tagged its child with: the sender's last wake seq (§ 6).
  { table: 'report_sends', column: 'batch', type: 'INTEGER' },
  // The tree rows' data (ADR 0042 § 17, attention/): NULL until the attention tracker, behind the
  // chain gate, first sees the session.
  { table: 'sessions', column: 'needs_you', type: 'INTEGER' },
  { table: 'sessions', column: 'crashed', type: 'INTEGER' },
  { table: 'sessions', column: 'last_status', type: 'TEXT' },
  { table: 'sessions', column: 'unread_seq', type: 'INTEGER' },
  // A field marshal's relay not yet carried (ADR 0042 § 13, routing/create-routing-marks.ts).
  { table: 'routing_marks', column: 'relayed_by', type: 'TEXT' },
  // The Claude account the session last spawned on, as JSON (account/account-columns.ts).
  { table: 'sessions', column: 'account', type: 'TEXT' },
  // When a `chain` manager's breaker tripped (ADR 0042 § 11, delivery/storm-breaker.ts); NULL
  // while it is not tripped.
  { table: 'sessions', column: 'breaker', type: 'TEXT' },
  // The archived manager that had no room for a session it sent to Unassigned (ADR 0042 § 15's
  // "was under X"); NULL otherwise, and once the session has a parent again.
  { table: 'sessions', column: 'was_under', type: 'TEXT' },
  // The breaker's last batch, and when its rolling count last started over (a trip or a reset),
  // so a restart rebuilds the count and misses no slot (§ 12); NULL for neither.
  { table: 'sessions', column: 'breaker_batch', type: 'TEXT' },
  { table: 'sessions', column: 'breaker_since', type: 'TEXT' },
  // A chain manager's last judged turn for § 6's late completion, as JSON
  // (routing/late-record.ts), so a turn from before a restart is judged after it; NULL for none.
  { table: 'routing_marks', column: 'late_turn', type: 'TEXT' },
  // § 22's late `idle` waiting for a routed captain (routing/idle-watch.ts): 1 from `each` sends,
  // 2 when every send was `batch`; NULL for none. Kept so a start releases it (§§ 12, 19).
  { table: 'routing_marks', column: 'idle_pending', type: 'INTEGER' },
  // When a session that only asked about a watched PR (the Flux PR tools) last asked, so the
  // poller lets go of it after a day without asking (ADR 0045, follow-up); NULL for one that
  // published the PR.
  { table: 'pr_watch', column: 'asked', type: 'TEXT' },
  // Each session's last report, its kind, summary, seq and time (ADR 0046 § 2,
  // attention/last-report.ts); NULL until the session first reports.
  { table: 'sessions', column: 'report_kind', type: 'TEXT' },
  { table: 'sessions', column: 'report_summary', type: 'TEXT' },
  { table: 'sessions', column: 'report_seq', type: 'INTEGER' },
  { table: 'sessions', column: 'report_at', type: 'TEXT' },
  // 1 once the session is deleted (`sessions.archive` with `removeWorktree`, ADR 0063 slice 3),
  // NULL otherwise and again after an unarchive.
  { table: 'sessions', column: 'deleted', type: 'INTEGER' },
  // When a usage window was last read, and the first reading since its reset (its utilisation
  // and time), the Spend page's projection (ADR 0063 § 11); NULL for a reading from before them.
  { table: 'account_usage', column: 'read_at', type: 'TEXT' },
  { table: 'account_usage', column: 'first_utilisation', type: 'REAL' },
  { table: 'account_usage', column: 'first_at', type: 'TEXT' },
];

const addMissingColumns = (db: DatabaseSync): void => {
  for (const { table, column, type } of addedColumns) {
    const present = db
      .prepare(`SELECT name FROM pragma_table_info(?) WHERE name = ?`)
      .get(table, column);
    if (present === undefined) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
};

export const openDatabase = (path: string): DatabaseSync => {
  const db = new DatabaseSync(path);
  db.exec(schema);
  addMissingColumns(db);
  // After the columns: the read indexes name events.parent, which an older table gains above.
  db.exec(eventsReadSql.indexes);
  db.exec(prPollerSql.indexes);
  db.exec(spendSql.indexes);
  runMigrations(db);
  return db;
};
