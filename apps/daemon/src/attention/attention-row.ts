import type { KnownEvent, SessionSummary } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import { clipLine } from '../clip-line.ts';
import { parseReport } from '../routing/parse-report.ts';
import type { Latches } from './attention-fold.ts';
import { attentionFold } from './attention-fold.ts';

// One logged event folded into the session's attention columns (ADR 0042 § 17): the latches
// (attention-fold.ts), the last report's `status:` line, and the unread seq. `Run` is what the
// event stream says about the session's current turn, kept in memory: after a restart every
// session is idle (settle-orphans.ts), so nothing of it needs to survive one.
//
// Cheap for every session, chain or not: an event that moves only the unread seq writes nothing.
// That seq is kept in memory and written with the next change the chip shows (a latch, the
// `status:` line) or the next `session.state` (a turn's start and end), so a turn of any length
// costs a handful of writes and frames, and the unread count moves at the turn's end. `fold`
// returns whether the row was written; `flush` writes every unread seq still in memory, before a
// session list goes to a device (hello, `sessions.list`), so a reconnect counts what it missed.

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

// The row's line: a `flux_report`'s status as it is (ADR 0063 § 4), a notify's parsed `status:`.
const statusOf = (event: KnownEvent): string | null => {
  if (event.parent !== undefined) return null;
  if (event.type === 'report') return clipLine(event.payload.status);
  if (event.type !== 'notify') return null;
  const report = parseReport(event.payload.summary);
  return report === null ? null : clipLine(report.status);
};

const needsValue = (l: Latches): number => {
  if (!l.needsYou) return 0;
  return l.askNeeds ? 2 : 1;
};

// The chip's own columns as they stand: nothing to write but the unread seq.
const unchanged = (
  row: Record<string, unknown>,
  next: readonly [number, number | null, unknown],
): boolean =>
  next[0] === row['needs_you'] &&
  next[1] === (row['crashed'] ?? null) &&
  next[2] === (row['last_status'] ?? null);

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

export interface AttentionRow {
  fold: (event: KnownEvent, record: SessionSummary, run: Run) => boolean;
  flush: () => void;
  // The operator's message joined a running turn (ADR 0057): a latched "needs you" clears, as an
  // `operator` turn would, but not one an open escalated ask set. True when the row changed.
  operatorWrote: (session: string) => boolean;
}

export const attentionRow = (db: DatabaseSync): AttentionRow => {
  const select = db.prepare(
    'SELECT needs_you, crashed, last_status, unread_seq FROM sessions WHERE session = ?',
  );
  const write = db.prepare(
    `UPDATE sessions SET needs_you = ?, crashed = ?, last_status = ?, unread_seq = ?
      WHERE session = ?`,
  );
  const unreadOnly = db.prepare('UPDATE sessions SET unread_seq = ? WHERE session = ?');
  const pending = new Map<string, number>();
  const flush = (): void => {
    for (const [session, seq] of pending) unreadOnly.run(seq, session);
    pending.clear();
  };
  const fold = (event: KnownEvent, record: SessionSummary, run: Run): boolean => {
    const row = select.get(event.session);
    if (row === undefined) return false;
    const latches = latchesAfter(row, event, record, run);
    advance(run, event);
    const eligible = !audit.has(event.type) && !run.wakeOnly;
    const before = pending.get(event.session) ?? row['unread_seq'] ?? null;
    const unread = eligible ? event.seq : before;
    const next = [
      needsValue(latches),
      latches.crashed ? (latches.crashNeeds ? 2 : 1) : null,
      statusOf(event) ?? row['last_status'] ?? null,
    ] as const;
    if (unchanged(row, next) && event.type !== 'session.state') {
      if (typeof unread === 'number') pending.set(event.session, unread);
      return false;
    }
    pending.delete(event.session);
    write.run(...next, unread, event.session);
    return true;
  };
  // As `latched` in the fold: clearing drops the crash's marker too.
  const clearNeeds = db.prepare(
    `UPDATE sessions SET needs_you = 0, crashed = CASE WHEN crashed IS NULL THEN NULL ELSE 1 END
      WHERE session = ? AND needs_you = 1`,
  );
  // The frame it sends reads the row, so the unread seq a turn kept in memory is written first.
  const operatorWrote = (session: string): boolean => {
    if (clearNeeds.run(session).changes === 0) return false;
    const seq = pending.get(session);
    if (seq !== undefined) unreadOnly.run(seq, session);
    pending.delete(session);
    return true;
  };
  return { fold, flush, operatorWrote };
};
