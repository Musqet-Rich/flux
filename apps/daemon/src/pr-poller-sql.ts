// The SQL behind the PR poller's reads of the log (ADR 0045): one partial index over just the
// `pr.published` and `pr.changed` rows (a sliver of a busy log; a long-lived session holds
// hundreds of thousands of events) and the two queries it serves, kept together because a partial
// index is only used by a query that repeats its WHERE terms. Additive, so no migration (ADR 0024
// § 5): IF NOT EXISTS builds it once, on an older database's first boot after the update.

const prRows = "type IN ('pr.published', 'pr.changed')";

const indexes = `CREATE INDEX IF NOT EXISTS events_pr ON events (session, seq) WHERE ${prRows};`;

const columns = 'SELECT session, seq, ts, type, payload, parent FROM events';

// Every session's, for the watch list a start reads back; one session's, for a PR published now.
// INDEXED BY: for one session SQLite prefers the primary key, which reads every row of a busy
// session (100 ms for 654k events) where the partial index reads its few PR rows (1 ms).
const fleet = `${columns} INDEXED BY events_pr WHERE ${prRows} ORDER BY session, seq`;
const session = `${columns} INDEXED BY events_pr WHERE ${prRows} AND session = :session ORDER BY seq`;

export const prPollerSql: { indexes: string; fleet: string; session: string } = {
  indexes,
  fleet,
  session,
};
