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

export interface Run {
  inTurn: boolean;
  interrupted: boolean;
  // In `waiting_user`: an ask is open.
  asking: boolean;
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

const statusOf = (event: KnownEvent): string | null => {
  if (event.type !== 'notify' || event.parent !== undefined) return null;
  const report = parseReport(event.payload.summary);
  return report === null ? null : clipLine(report.status);
};

const needsValue = (l: Latches): number => {
  if (!l.needsYou) return 0;
  return l.askNeeds ? 2 : 1;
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
    // `crashed` is 1, or 2 when the crash is what set `needs_you`; `needs_you` is 0, 1, or 2 when
    // an escalation while asking is what set it.
    const crashed = row['crashed'];
    const was = {
      needsYou: row['needs_you'] === 1 || row['needs_you'] === 2,
      crashed: crashed !== null,
      crashNeeds: crashed === 2,
      askNeeds: row['needs_you'] === 2,
    };
    const context = {
      routed: record.parent !== undefined,
      marshal: record.chain === true && record.parent === undefined,
      parent: record.parent,
      inTurn: run.inTurn,
      interrupted: run.interrupted,
      asking: run.asking,
    };
    // A subagent's events are the agent's work, not its outcomes: they move no latch.
    const latches = event.parent === undefined ? attentionFold(was, event, context) : was;
    advance(run, event);
    const eligible = !audit.has(event.type) && !run.wakeOnly;
    write.run(
      needsValue(latches),
      latches.crashed ? (latches.crashNeeds ? 2 : 1) : null,
      statusOf(event) ?? row['last_status'] ?? null,
      eligible ? event.seq : (row['unread_seq'] ?? null),
      event.session,
    );
  };
};
