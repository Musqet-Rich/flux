import type { DatabaseSync } from 'node:sqlite';

import { DaemonError } from './daemon-error.ts';

// The session meter's columns on the sessions row (supervisor-meter.ts), read and written apart
// from the rest, and like the context columns leaving `updated_at` alone: a count on every model
// call is not activity the list should sort by.

// The span: the prompt tokens counted since it started (0 when none are kept), and when and why
// it started; `since` and `from` are null until the first compaction or `/clear` after the
// columns came (supervisor-meter.ts falls back then).
export interface MeterSpanRow {
  tokens: number;
  since: string | null;
  from: 'compaction' | 'clear' | null;
}

export interface MeterColumns {
  meterSpan: (session: string) => MeterSpanRow;
  addMeterTokens: (session: string, tokens: number) => void;
  // Stamps the store's time and zeroes the count in one statement.
  startMeterSpan: (session: string, from: NonNullable<MeterSpanRow['from']>) => void;
}

const missing = (session: string): DaemonError =>
  new DaemonError('not_found', `no session ${session}`);

const found = (session: string, changes: number | bigint): void => {
  if (Number(changes) === 0) throw missing(session);
};

const spanFrom = (value: unknown): MeterSpanRow['from'] =>
  value === 'compaction' || value === 'clear' ? value : null;

export const sessionMeterColumns = (db: DatabaseSync, now: () => Date): MeterColumns => {
  const read = db.prepare(
    'SELECT meter_tokens, meter_since, meter_from FROM sessions WHERE session = ?',
  );
  const add = db.prepare(
    'UPDATE sessions SET meter_tokens = COALESCE(meter_tokens, 0) + ? WHERE session = ?',
  );
  const start = db.prepare(
    'UPDATE sessions SET meter_tokens = 0, meter_since = ?, meter_from = ? WHERE session = ?',
  );
  return {
    meterSpan: (session) => {
      const row = read.get(session);
      if (row === undefined) throw missing(session);
      const tokens = row['meter_tokens'];
      const since = row['meter_since'];
      return {
        tokens: typeof tokens === 'number' ? tokens : 0,
        since: typeof since === 'string' ? since : null,
        from: spanFrom(row['meter_from']),
      };
    },
    addMeterTokens: (session, tokens) => {
      found(session, add.run(tokens, session).changes);
    },
    startMeterSpan: (session, from) => {
      found(session, start.run(now().toISOString(), from, session).changes);
    },
  };
};
