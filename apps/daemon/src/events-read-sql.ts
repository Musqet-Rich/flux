// The SQL behind a manager's `flux_read` with `full` (manager-events.ts): two partial indexes over
// just the rows it reads (top-level report, notify, reply and state events, a sliver of a busy
// log) and the two queries they serve, kept in one place because a partial index is only used by
// a query that repeats its WHERE terms. Additive, so no migration (ADR 0024 § 5): IF NOT EXISTS builds them
// once, on an older database's first boot after the update. A partial index's WHERE cannot change
// in place, so `report` joining the set (ADR 0063 § 2) built the `_v2` pair and dropped the first.

const readable =
  "type IN ('report', 'notify', 'msg.assistant', 'session.state') AND parent IS NULL";

const indexes = `
  DROP INDEX IF EXISTS events_read_fleet;
  DROP INDEX IF EXISTS events_read_session;
  CREATE INDEX IF NOT EXISTS events_read_fleet_v2 ON events (type, ts) WHERE ${readable};
  CREATE INDEX IF NOT EXISTS events_read_session_v2 ON events (session, type, ts) WHERE ${readable};
`;

// A row with no `payload.level` (a reply, a state change) passes a level filter untouched.
const where = `${readable} AND type = :type AND ts > :after AND (:level IS NULL OR json_extract(payload, '$.level') IS NULL OR json_extract(payload, '$.level') = :level)`;

const columns = 'SELECT session, seq, ts, type, payload, parent FROM events';

// Each walks one type's rows newest first and stops at :limit; ties on ts break on session, then
// seq, each index's own order, so no sort runs.
const fleet = `${columns} WHERE ${where} ORDER BY ts DESC, session DESC, seq DESC LIMIT :limit`;
const session = `${columns} WHERE session = :session AND ${where} ORDER BY ts DESC, seq DESC LIMIT :limit`;

// One value export per file (engineering.md § Code style).
export const eventsReadSql: { indexes: string; fleet: string; session: string } = {
  indexes,
  fleet,
  session,
};
