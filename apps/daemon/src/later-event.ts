import type { FluxEvent } from '@flux/protocol';

// Code-unit order, as SQLite's BINARY collation compares, not the locale's.
const order = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// Newest first, ties broken as the events-read queries break them (events-read-sql.ts): by
// session, then seq. Shared by the event log's merge and a manager's per-session read.
export const laterEvent = (a: FluxEvent, b: FluxEvent): number =>
  order(b.ts, a.ts) || order(b.session, a.session) || b.seq - a.seq;
