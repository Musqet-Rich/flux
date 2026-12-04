import type { DatabaseSync } from 'node:sqlite';

import { atomically } from '../atomically.ts';
import { coalesceEntry } from './coalesce-entry.ts';
import type { EntryState, InboxEntry, NewEntry } from './inbox-entry.ts';
import { inboxRow } from './inbox-row.ts';

// The `chain` managers' inboxes (ADR 0042 § 7), in the `inbox` table. Store only: the router
// (S2-11) adds entries and delivery (S2-12) moves them. An entry is written only for a `chain`
// manager, so with the chain gate off (chain-gate.ts) no session is one and nothing is written.

// How the turn that carried a wake ended (§ 7): without error, with an error, a crash or a
// restart (back to `queued`, one more failure), or interrupted by the operator (digest entries
// count as delivered, asks and waking entries go back to `queued` to ride along).
export type WakeOutcome = 'delivered' | 'failed' | 'interrupted';

export interface InboxStore {
  // Inserts the entry, superseding what § 7's coalescing says it replaces, and calls `emit`
  // (which appends the `routed` event) inside the same transaction, so both land or neither.
  // Null, writing nothing, when `manager` is not a `chain` session.
  add: (entry: NewEntry, emit: (stored: InboxEntry) => void) => InboxEntry | null;
  // A manager's entries in these states, oldest first.
  entries: (manager: string, states: readonly EntryState[]) => InboxEntry[];
  // `queued` → `in_flight`, bound to the `wake` event at `wakeSeq` on the manager's log.
  start: (manager: string, ids: readonly string[], wakeSeq: number) => void;
  settle: (manager: string, wakeSeq: number, outcome: WakeOutcome) => void;
  // The entry went to the phone; false when it was no longer `queued` or `in_flight`.
  escalate: (manager: string, id: string) => boolean;
  // An ask settled some other way (§ 9): its open entries, in every inbox, are dropped.
  dropAsk: (askId: string) => InboxEntry[];
}

const open = `state IN ('queued', 'in_flight')`;

const statements = (db: DatabaseSync) => ({
  chain: db.prepare('SELECT chain FROM sessions WHERE session = ?'),
  list: db.prepare(
    'SELECT * FROM inbox WHERE manager = ? AND state IN (SELECT value FROM json_each(?)) ORDER BY rowid',
  ),
  insert: db.prepare(
    `INSERT INTO inbox (manager, id, child, kind, state, waking, text, history, supersedes,
      reply_seq, ask_id, operator, operator_pushed, stuck_exempt, wake_seq, failures, created_at,
      updated_at) VALUES ($manager, $id, $child, $kind, $state, $waking, $text, $history,
      $supersedes, $reply_seq, $ask_id, $operator, $operator_pushed, $stuck_exempt, $wake_seq,
      $failures, $created_at, $updated_at)`,
  ),
  supersede: db.prepare(
    `UPDATE inbox SET state = 'superseded', updated_at = ? WHERE manager = ? AND id = ?`,
  ),
  start: db.prepare(
    `UPDATE inbox SET state = 'in_flight', wake_seq = ?, updated_at = ?
      WHERE manager = ? AND id = ? AND state = 'queued'`,
  ),
  delivered: db.prepare(
    `UPDATE inbox SET state = 'delivered', updated_at = ?
      WHERE manager = ? AND wake_seq = ? AND state = 'in_flight'`,
  ),
  failed: db.prepare(
    `UPDATE inbox SET state = 'queued', wake_seq = NULL, failures = failures + 1, updated_at = ?
      WHERE manager = ? AND wake_seq = ? AND state = 'in_flight'`,
  ),
  interrupted: db.prepare(
    `UPDATE inbox SET
      state = CASE WHEN waking = 0 AND kind <> 'ask' THEN 'delivered' ELSE 'queued' END,
      wake_seq = CASE WHEN waking = 0 AND kind <> 'ask' THEN wake_seq END, updated_at = ?
      WHERE manager = ? AND wake_seq = ? AND state = 'in_flight'`,
  ),
  escalate: db.prepare(
    `UPDATE inbox SET state = 'escalated', updated_at = ? WHERE manager = ? AND id = ? AND ${open}`,
  ),
  dropAsk: db.prepare(
    `UPDATE inbox SET state = 'dropped', updated_at = ? WHERE ask_id = ? AND ${open} RETURNING *`,
  ),
});

const flag = (on: boolean): number | null => (on ? 1 : null);

const listed = (rows: Record<string, unknown>[]): InboxEntry[] => rows.map((row) => inboxRow(row));

const insertEntry = (
  st: ReturnType<typeof statements>,
  entry: NewEntry,
  at: string,
): InboxEntry => {
  const c = coalesceEntry(entry, at, listed(st.list.all(entry.manager, '["queued"]')));
  for (const id of c.replaced) st.supersede.run(at, entry.manager, id);
  const row = {
    manager: entry.manager,
    id: entry.id,
    child: entry.child,
    kind: entry.kind,
    state: 'queued',
    waking: c.waking ? 1 : 0,
    text: entry.text,
    history: c.history,
    supersedes: JSON.stringify(c.supersedes),
    reply_seq: entry.replySeq ?? null,
    ask_id: entry.askId ?? null,
    operator: entry.operator ?? null,
    operator_pushed: flag(c.operatorPushed),
    stuck_exempt: flag(c.stuckExempt),
    wake_seq: null,
    failures: 0,
    created_at: at,
    updated_at: at,
  };
  st.insert.run(row);
  return inboxRow(row);
};

export const createInboxStore = (db: DatabaseSync, now: () => Date): InboxStore => {
  const st = statements(db);
  const stamp = (): string => now().toISOString();
  return {
    add: (entry, emit) =>
      atomically(db, () => {
        if (st.chain.get(entry.manager)?.['chain'] !== 1) return null;
        const stored = insertEntry(st, entry, stamp());
        emit(stored);
        return stored;
      }),
    entries: (manager, states) => listed(st.list.all(manager, JSON.stringify(states))),
    start: (manager, ids, wakeSeq) => {
      atomically(db, () => {
        for (const id of ids) st.start.run(wakeSeq, stamp(), manager, id);
      });
    },
    settle: (manager, wakeSeq, outcome) => {
      st[outcome].run(stamp(), manager, wakeSeq);
    },
    escalate: (manager, id) => Number(st.escalate.run(stamp(), manager, id).changes) > 0,
    dropAsk: (askId) => listed(st.dropAsk.all(stamp(), askId)),
  };
};
