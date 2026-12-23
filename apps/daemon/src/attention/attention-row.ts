import type { KnownEvent, SessionSummary } from '@flux/protocol';
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';

import { clipLine } from '../clip-line.ts';
import { parseReport } from '../routing/parse-report.ts';
import type { Latches } from './attention-fold.ts';
import { attentionFold } from './attention-fold.ts';
import { replyLine } from './reply-line.ts';

// One logged event folded into the session's attention columns (ADR 0042 § 17): the latches
// (attention-fold.ts), the row's line, and the unread seq. `Run` is what the
// event stream says about the session's current turn, kept in memory: after a restart every
// session is idle (settle-orphans.ts), so nothing of it needs to survive one.
//
// Cheap for every session, chain or not: an event that moves only the unread seq, or the line a
// reply sets, writes nothing. Both are kept in memory and written with the next change the chip
// shows (a latch, a report's line) or the next `session.state` (a turn's start and end), so a turn
// of any length costs a handful of writes and frames, and both move at the turn's end. `fold`
// returns whether the row was written; `flush` writes what is still in memory, before a session
// list goes to a device (hello, `sessions.list`), so a reconnect shows what it missed.

export interface Run {
  inTurn: boolean;
  interrupted: boolean;
  // In `waiting_user`: an ask is open.
  asking: boolean;
  // Inside a wake row: from a `wake` to the next turn that is not `wake`-only.
  wakeOnly: boolean;
}

// Audit rows (§ 17), never unread; `manager.answered` is § 9's sibling of `manager.acted`, and
// `open` (ADR 0063 § 1.4) an info card on the parent.
const audit = new Set([
  'open',
  'routed',
  'escalated',
  'manager.acted',
  'manager.answered',
  'wake',
  'turn.started',
]);

// What the event says about the turn the session is in, after the latches have read it. An
// interrupt is forgotten when a turn ends or starts, so it never hides a later turn's crash. A
// `wake` opens a wake row only between turns: one logged inside a turn rode along with it.
const advance = (run: Run, event: KnownEvent): void => {
  if (event.type === 'session.state') {
    const inTurn = event.payload.state === 'running' || event.payload.state === 'waiting_user';
    if (inTurn !== run.inTurn) run.interrupted = false;
    run.inTurn = inTurn;
    run.asking = event.payload.state === 'waiting_user';
  } else if (event.type === 'wake' && !run.inTurn) run.wakeOnly = true;
  else if (event.type === 'turn.started') {
    const p = event.payload.provenance ?? [];
    run.wakeOnly = p.length > 0 && p.every((source) => source === 'wake');
  }
};

// The line a report sets: a `flux_report`'s status as it is (ADR 0063 § 4), a notify's parsed `status:`.
const statusOf = (event: KnownEvent): string | null => {
  if (event.parent !== undefined) return null;
  if (event.type === 'report') return clipLine(event.payload.status);
  if (event.type !== 'notify') return null;
  const report = parseReport(event.payload.summary);
  return report === null ? null : clipLine(report.status);
};

// The line a reply sets: a session with no parent has no `flux_report`, so its row says what it
// last wrote. One with a parent keeps its report's.
const replyOf = (event: KnownEvent, record: SessionSummary): string | null =>
  event.type === 'msg.assistant' && event.parent === undefined && record.parent === undefined
    ? replyLine(event.payload.text)
    : null;

const needsValue = (l: Latches): number => {
  if (!l.needsYou) return 0;
  return l.askNeeds ? 2 : 1;
};

// The chip's own columns as they stand: nothing to write but what is kept in memory.
const unchanged = (
  row: Record<string, unknown>,
  next: readonly [number, number | null],
  reported: string | null,
): boolean =>
  next[0] === row['needs_you'] &&
  next[1] === (row['crashed'] ?? null) &&
  (reported === null || reported === row['last_status']);

// The latches after the event. `crashed` is 1, or 2 when the crash is what set `needs_you`;
// `needs_you` is 0, 1, or 2 when an escalation while asking is what set it.
const latchesAfter = (
  row: Record<string, unknown>,
  event: KnownEvent,
  record: SessionSummary,
  run: Run,
): Latches => {
  const crashed = row['crashed'];
  const was = {
    needsYou: row['needs_you'] === 1 || row['needs_you'] === 2,
    crashed: crashed !== null,
    crashNeeds: crashed === 2,
    askNeeds: row['needs_you'] === 2,
  };
  const context = {
    routed: record.parent !== undefined,
    director: record.chain === true && record.parent === undefined,
    parent: record.parent,
    inTurn: run.inTurn,
    interrupted: run.interrupted,
    asking: run.asking,
  };
  // A subagent's events are the agent's work, not its outcomes: they move no latch.
  return event.parent === undefined ? attentionFold(was, event, context) : was;
};

// What a turn's own events move, kept in memory between writes.
interface Held {
  line: SQLOutputValue;
  unread: SQLOutputValue;
}

export interface AttentionRow {
  fold: (event: KnownEvent, record: SessionSummary, run: Run) => boolean;
  flush: () => void;
  // The operator's message joined a running turn (ADR 0057): a latched "needs you" clears, as an
  // `operator` turn would, but not one an open escalated ask set. True when the row changed.
  operatorWrote: (session: string) => boolean;
}

// `writeHeld` writes what a turn kept in memory for the session.
const operatorWrote = (
  db: DatabaseSync,
  writeHeld: (session: string) => void,
): AttentionRow['operatorWrote'] => {
  // As `latched` in the fold: clearing drops the crash's marker too.
  const clearNeeds = db.prepare(
    `UPDATE sessions SET needs_you = 0, crashed = CASE WHEN crashed IS NULL THEN NULL ELSE 1 END
      WHERE session = ? AND needs_you = 1`,
  );
  return (session) => {
    if (clearNeeds.run(session).changes === 0) return false;
    // The frame it sends reads the row.
    writeHeld(session);
    return true;
  };
};

export const attentionRow = (db: DatabaseSync): AttentionRow => {
  const select = db.prepare(
    'SELECT needs_you, crashed, last_status, unread_seq FROM sessions WHERE session = ?',
  );
  const write = db.prepare(
    `UPDATE sessions SET needs_you = ?, crashed = ?, last_status = ?, unread_seq = ?
      WHERE session = ?`,
  );
  const heldOnly = db.prepare(
    'UPDATE sessions SET last_status = ?, unread_seq = ? WHERE session = ?',
  );
  const pending = new Map<string, Held>();
  const writeHeld = (session: string): void => {
    const held = pending.get(session);
    if (held !== undefined) heldOnly.run(held.line, held.unread, session);
    pending.delete(session);
  };
  const flush = (): void => {
    for (const session of pending.keys()) writeHeld(session);
  };
  const fold = (event: KnownEvent, record: SessionSummary, run: Run): boolean => {
    const row = select.get(event.session);
    if (row === undefined) return false;
    const latches = latchesAfter(row, event, record, run);
    advance(run, event);
    const before = pending.get(event.session) ?? {
      line: row['last_status'] ?? null,
      unread: row['unread_seq'] ?? null,
    };
    const reported = statusOf(event);
    const held = {
      line: reported ?? replyOf(event, record) ?? before.line,
      unread: audit.has(event.type) || run.wakeOnly ? before.unread : event.seq,
    };
    const next = [
      needsValue(latches),
      latches.crashed ? (latches.crashNeeds ? 2 : 1) : null,
    ] as const;
    if (unchanged(row, next, reported) && event.type !== 'session.state') {
      pending.set(event.session, held);
      return false;
    }
    pending.delete(event.session);
    write.run(...next, held.line, held.unread, event.session);
    return true;
  };
  return { fold, flush, operatorWrote: operatorWrote(db, writeHeld) };
};
