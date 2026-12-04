import type { KnownEvent, SessionSummary } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import { clipLine } from '../clip-line.ts';
import { parseReport } from '../routing/parse-report.ts';
import { attentionFold } from './attention-fold.ts';

// One logged event folded into the session's attention columns (ADR 0042 § 17): the latches
// (attention-fold.ts), the last report's `status:` line, and the unread seq. `Run` is what the
// event stream says about the session's current turn, kept in memory: after a restart every
// session is idle (settle-orphans.ts), so nothing of it needs to survive one.

export interface Run {
  inTurn: boolean;
  interrupted: boolean;
  // Inside a wake row: from a `wake` to the next turn that is not `wake`-only.
  wakeOnly: boolean;
}

// Audit rows (§ 17), never unread; `manager.answered` is § 9's sibling of `manager.acted`.
const audit = new Set([
  'routed',
  'escalated',
  'manager.acted',
  'manager.answered',
  'wake',
  'turn.started',
]);

// What the event says about the turn the session is in, after the latches have read it.
const advance = (run: Run, event: KnownEvent): void => {
  if (event.type === 'session.state') {
    run.inTurn = event.payload.state === 'running' || event.payload.state === 'waiting_user';
    if (!run.inTurn) run.interrupted = false;
  } else if (event.type === 'wake') run.wakeOnly = true;
  else if (event.type === 'turn.started') {
    const p = event.payload.provenance ?? [];
    run.wakeOnly = p.length > 0 && p.every((source) => source === 'wake');
  }
};

const statusOf = (event: KnownEvent): string | null => {
  if (event.type !== 'notify' || event.parent !== undefined) return null;
  const report = parseReport(event.payload.summary);
  return report === null ? null : clipLine(report.status);
};

export const attentionRow = (db: DatabaseSync) => {
  const select = db.prepare(
    'SELECT needs_you, crashed, last_status, unread_seq FROM sessions WHERE session = ?',
  );
  const write = db.prepare(
    `UPDATE sessions SET needs_you = ?, crashed = ?, last_status = ?, unread_seq = ?
      WHERE session = ?`,
  );
  return (event: KnownEvent, record: SessionSummary, run: Run): void => {
    const row = select.get(event.session);
    if (row === undefined) return;
    const was = { needsYou: row['needs_you'] === 1, crashed: row['crashed'] === 1 };
    const context = {
      routed: record.parent !== undefined,
      marshal: record.chain === true && record.parent === undefined,
      parent: record.parent,
      inTurn: run.inTurn,
      interrupted: run.interrupted,
    };
    // A subagent's events are the agent's work, not its outcomes: they move no latch.
    const latches = event.parent === undefined ? attentionFold(was, event, context) : was;
    advance(run, event);
    const eligible = !audit.has(event.type) && !run.wakeOnly;
    write.run(
      latches.needsYou ? 1 : 0,
      latches.crashed ? 1 : null,
      statusOf(event) ?? row['last_status'] ?? null,
      eligible ? event.seq : (row['unread_seq'] ?? null),
      event.session,
    );
  };
};
