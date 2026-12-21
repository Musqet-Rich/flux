// The SQL behind `spend.read` (ADR 0063 § 11): a partial index over the `turn.ended` rows alone,
// a sliver of a busy log, and the one query it serves, kept together because a partial index is
// only used by a query that repeats its WHERE term. Additive, so no migration: IF NOT EXISTS
// builds it once, on an older database's first boot after the update.

const indexes = `
  CREATE INDEX IF NOT EXISTS events_turns ON events (ts) WHERE type = 'turn.ended';
`;

const keys = ['input', 'output', 'cacheRead', 'cacheWrite'] as const;

// A turn's own usage count, 0 for a turn that logged none.
const count = (key: string): string => `COALESCE(json_extract(payload, '$.usage.${key}'), 0)`;

const sums = keys
  .map(
    (key) =>
      `SUM(CASE WHEN ts >= :today THEN ${count(key)} ELSE 0 END) AS today_${key},
       SUM(${count(key)}) AS week_${key}`,
  )
  .join(',\n');

// Each session's `turn.ended` usage since :week, and the part since :today, both ISO instants as
// `toISOString` writes them, so they compare with `ts` as text. Subagent rows count as
// `sessions.cost` counts them.
// INDEXED BY: with no ANALYZE stats SQLite would rather scan the whole log in key order to save
// the GROUP BY's sort, and it makes the query fail loudly should the index ever go.
const turns = `SELECT session, ${sums} FROM events INDEXED BY events_turns
  WHERE type = 'turn.ended' AND ts >= :week GROUP BY session`;

// One value export per file (engineering.md § Code style).
export const spendSql: { indexes: string; turns: string; keys: typeof keys } = {
  indexes,
  turns,
  keys,
};
