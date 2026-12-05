import type { DatabaseSync } from 'node:sqlite';

import { atomically } from '../atomically.ts';
import type { Merged } from './coalesce-entry.ts';
import { coalesceEntry } from './coalesce-entry.ts';
import type { EntryState, InboxEntry, NewEntry } from './inbox-entry.ts';
import { inboxRow } from './inbox-row.ts';

// The `chain` managers' inboxes (ADR 0042 § 7), in the `inbox` table. Store only: the router
// (S2-11) adds entries and delivery (S2-12) moves them. An entry is written only for a `chain`
// manager, so with the chain gate off (chain-gate.ts) no session is one and nothing is written.
// Whether that manager is live (not archived or `down`, § 5) is the router's check (S2-11).

// How the turn that carried a wake ended (§ 7): without error, with an error, a crash or a
// restart (back to `queued`, one more failure), or interrupted by the operator (digest entries
// count as delivered, asks and waking entries go back to `queued` to ride along). An entry back
// in `queued` coalesces like a new one: a newer queued entry it would supersede absorbs it.
// `refused`: the wake was never sent (the session took another write first, or closed), so its
// entries go back to `queued` with no failure.
export type WakeOutcome = 'delivered' | 'failed' | 'interrupted' | 'refused';

export interface InboxStore {
  // Inserts the entry, superseding what § 7's coalescing says it replaces, and calls `emit`
  // (which appends the `routed` event) inside the same transaction, so both land or neither.
  // Null, writing nothing, when `manager` is not a `chain` session.
  add: (entry: NewEntry, emit: (stored: InboxEntry) => void) => InboxEntry | null;
  // A manager's entries in these states, oldest first.
  entries: (manager: string, states: readonly EntryState[]) => InboxEntry[];
  // `queued` → `in_flight` for those of `ids` still queued, then `emit` with them (which appends
  // the `wake` event and returns its seq), and binds them to that seq, all in one transaction.
  // Returns the entries moved; with none, `emit` is not called.
  start: (
    manager: string,
    ids: readonly string[],
    emit: (moved: InboxEntry[]) => number,
  ) => InboxEntry[];
  // A wake for these queued entries could not be made (its move rolled back): one more failure
  // each, so a recurring fault shows as one does on a failed turn.
  failQueued: (manager: string, ids: readonly string[]) => void;
  // Settles the entries bound to `wakeSeq`, and returns those it delivered; a second call for it
  // finds none.
  settle: (manager: string, wakeSeq: number, outcome: WakeOutcome) => InboxEntry[];
  // One entry, in any state; null when there is none.
  find: (manager: string, id: string) => InboxEntry | null;
  // § 11's storm: `child`'s queued waking entries other than asks drop to digest, in every inbox.
  // Returns those demoted.
  demote: (child: string) => InboxEntry[];
  // The entry went to the phone; false when it was no longer `queued` or `in_flight`.
  escalate: (manager: string, id: string) => boolean;
  // An ask settled some other way (§ 9): its open entries, in every inbox, are dropped.
  dropAsk: (askId: string) => InboxEntry[];
  // The operator's override (§ 15). One open entry dropped; false when it was not open.
  drop: (manager: string, id: string) => boolean;
  // The open entries about `child`, in every inbox, oldest first.
  about: (child: string) => InboxEntry[];
  // `from`'s open entries move to `to`'s inbox, `queued` again and coalesced there; one `to`
  // already holds a copy of is dropped. Returns those moved.
  move: (from: string, to: string) => InboxEntry[];
  // § 20: `child`'s entries held not deliverable (`stuckExempt`, a folded failure push) are
  // released, both stuck clocks starting now, marked `operatorPushed` when the push carrying them
  // was sent; every held entry with `child` null (a daemon start drops what held them).
  release: (child: string | null, pushed: boolean) => void;
  // The child has new work (§ 22): its queued late `idle` entries are dropped, and no queued
  // entry about it says `idle` any more; one in flight does the same if it comes back (`settle`).
  unidle: (child: string) => void;
  // § 6: the manager's whole subtree went quiet through a turn that wasn't `operator`-only, so its
  // queued progress entries' flush is due (digest-flush.ts).
  progressDue: (manager: string) => void;
  // Settled entries (delivered, escalated, superseded, dropped) last moved before `before` go,
  // but for those of each manager's latest wake; returns how many (slice gap G3).
  prune: (before: Date) => number;
  // The session was deleted: its settled entries go, all of its own inbox, and in every other
  // all but those of that manager's latest wake.
  purge: (session: string) => void;
}

const open = `state IN ('queued', 'in_flight')`;

// Settled, and not bound to its manager's latest wake: those rows stay whatever their age, since
// the batch tag (chain-floor/create-report-store.ts) and the latest delivery (wake-question.ts)
// read the highest `wake_seq` (slice gap G3).
const settledNotLatest = `NOT (${open}) AND (wake_seq IS NULL OR wake_seq <
  (SELECT MAX(i.wake_seq) FROM inbox AS i WHERE i.manager = inbox.manager))`;

// The idle flag goes (`inbox.idle` bits: 1 the flag, 2 stale in flight, 4 waking only by the
// flag, decided as entries coalesce, coalesce-entry.ts), and with it a waking the flag alone gave.
// Matched by bit 1 or 4 (`idle & 5`): an unflagged entry that absorbed a flag-woken one carries 4
// alone, and its waking still goes with the flag.
const unflag = `waking = CASE WHEN idle & 4 THEN 0 ELSE waking END, idle = NULL`;

// Back to `queued`, unbound, counting a failure or not.
const requeued = (db: DatabaseSync, failure: string) =>
  db.prepare(
    `UPDATE inbox SET state = 'queued', wake_seq = NULL, ${failure} updated_at = ?
      WHERE manager = ? AND wake_seq = ? AND state = 'in_flight' RETURNING *`,
  );

const statements = (db: DatabaseSync) => ({
  chain: db.prepare('SELECT chain FROM sessions WHERE session = ?'),
  list: db.prepare(
    'SELECT * FROM inbox WHERE manager = ? AND state IN (SELECT value FROM json_each(?)) ORDER BY rowid',
  ),
  insert: db.prepare(
    `INSERT INTO inbox (manager, id, child, kind, state, waking, text, history, supersedes, reply_seq,
      ask_id, operator, also, idle, operator_pushed, stuck_exempt, wake_seq, failures, arrived_at,
      created_at, updated_at, batch, progress) VALUES ($manager, $id, $child, $kind, $state, $waking,
      $text, $history, $supersedes, $reply_seq, $ask_id, $operator, $also, $idle, $operator_pushed,
      $stuck_exempt, $wake_seq, $failures, $arrived_at, $created_at, $updated_at, $batch, $progress)`,
  ),
  supersede: db.prepare(
    `UPDATE inbox SET state = 'superseded', updated_at = ? WHERE manager = ? AND id = ?`,
  ),
  absorb: db.prepare(
    `UPDATE inbox SET waking = $waking, operator_pushed = $operator_pushed,
      stuck_exempt = $stuck_exempt, history = $history, supersedes = $supersedes,
      failures = $failures, arrived_at = $arrived_at, updated_at = $updated_at,
      progress = $progress, idle = NULLIF((COALESCE(idle, 0) & ~4) | $woke, 0)
      WHERE manager = $manager AND id = $id`,
  ),
  start: db.prepare(
    `UPDATE inbox SET state = 'in_flight', updated_at = ?
      WHERE manager = ? AND id = ? AND state = 'queued' RETURNING *`,
  ),
  bind: db.prepare('UPDATE inbox SET wake_seq = ? WHERE manager = ? AND id = ?'),
  delivered: db.prepare(
    `UPDATE inbox SET state = 'delivered', updated_at = ?
      WHERE manager = ? AND wake_seq = ? AND state = 'in_flight' RETURNING *`,
  ),
  failed: requeued(db, 'failures = failures + 1,'),
  failQueued: db.prepare(
    `UPDATE inbox SET failures = failures + 1, updated_at = ?
      WHERE manager = ? AND id = ? AND state = 'queued'`,
  ),
  refused: requeued(db, ''),
  interrupted: db.prepare(
    `UPDATE inbox SET
      state = CASE WHEN waking = 0 AND kind <> 'ask' THEN 'delivered' ELSE 'queued' END,
      wake_seq = CASE WHEN waking = 0 AND kind <> 'ask' THEN wake_seq END, updated_at = ?
      WHERE manager = ? AND wake_seq = ? AND state = 'in_flight' RETURNING *`,
  ),
  escalate: db.prepare(
    `UPDATE inbox SET state = 'escalated', updated_at = ? WHERE manager = ? AND id = ? AND ${open}`,
  ),
  dropAsk: db.prepare(
    `UPDATE inbox SET state = 'dropped', updated_at = ? WHERE ask_id = ? AND ${open} RETURNING *`,
  ),
});

// The operator's override (§ 15): dropping and moving open entries; § 11's storms; and § 6's
// progress flush.
const overrideStatements = (db: DatabaseSync) => ({
  prune: db.prepare(`DELETE FROM inbox WHERE ${settledNotLatest} AND updated_at < ?`),
  purge: db.prepare(
    `DELETE FROM inbox WHERE NOT (${open}) AND (manager = ? OR (child = ? AND ${settledNotLatest}))`,
  ),
  progressDue: db.prepare(
    `UPDATE inbox SET progress = 2, updated_at = ?
      WHERE manager = ? AND state = 'queued' AND progress = 1`,
  ),
  find: db.prepare('SELECT * FROM inbox WHERE manager = ? AND id = ?'),
  demote: db.prepare(
    `UPDATE inbox SET waking = 0, updated_at = ?
      WHERE child = ? AND state = 'queued' AND waking = 1 AND kind <> 'ask' RETURNING *`,
  ),
  drop: db.prepare(
    `UPDATE inbox SET state = 'dropped', updated_at = ? WHERE manager = ? AND id = ? AND ${open}`,
  ),
  about: db.prepare(`SELECT * FROM inbox WHERE child = ? AND ${open} ORDER BY rowid`),
  move: db.prepare(
    `UPDATE OR IGNORE inbox SET manager = ?, state = 'queued', wake_seq = NULL, updated_at = ?
      WHERE manager = ? AND ${open} RETURNING *`,
  ),
  release: db.prepare(
    `UPDATE inbox SET stuck_exempt = NULL, operator_pushed = CASE WHEN ? THEN 1 ELSE operator_pushed
      END, arrived_at = ?, updated_at = ? WHERE (? IS NULL OR child = ?) AND stuck_exempt = 1
      AND ${open}`,
  ),
  dropAll: db.prepare(
    `UPDATE inbox SET state = 'dropped', updated_at = ? WHERE manager = ? AND ${open}`,
  ),
  dropIdle: db.prepare(
    `UPDATE inbox SET state = 'dropped', updated_at = ?
      WHERE child = ? AND kind = 'idle' AND state = 'queued'`,
  ),
  clearIdle: db.prepare(
    `UPDATE inbox SET ${unflag}, updated_at = ? WHERE child = ? AND state = 'queued' AND idle & 5`,
  ),
  // In flight, it can't be taken back yet: marked stale (`idle` bit 2) for `settle` to.
  markStale: db.prepare(
    `UPDATE inbox SET idle = COALESCE(idle, 0) | 2, updated_at = ?
      WHERE child = ? AND state = 'in_flight' AND (kind = 'idle' OR idle & 5)`,
  ),
  unstale: db.prepare(
    `UPDATE inbox SET state = CASE WHEN kind = 'idle' THEN 'dropped' ELSE state END, ${unflag},
      updated_at = ? WHERE manager = ? AND id = ? AND state = 'queued' AND idle & 2 RETURNING *`,
  ),
});

const flag = (on: boolean): number | null => (on ? 1 : null);

// `inbox.progress` (§ 6): 1 waiting, 2 due, NULL for none.
const progressColumn = (p: InboxEntry['progress']): number | null => {
  if (p === null) return null;
  return p === 'due' ? 2 : 1;
};

const listed = (rows: Record<string, unknown>[]): InboxEntry[] => rows.map((row) => inboxRow(row));

type Statements = ReturnType<typeof statements> & ReturnType<typeof overrideStatements>;

// The merged columns, as named parameters.
const mergedRow = (m: Merged) => ({
  waking: m.waking ? 1 : 0,
  woke: m.idleWoke ? 4 : 0,
  operator_pushed: flag(m.operatorPushed),
  stuck_exempt: flag(m.stuckExempt),
  history: m.history,
  supersedes: JSON.stringify(m.supersedes),
  failures: m.failures,
  arrived_at: m.arrivedAt,
  progress: progressColumn(m.progress),
});

const insertEntry = (st: Statements, entry: NewEntry, at: string): InboxEntry => {
  const queued = listed(st.list.all(entry.manager, '["queued"]'));
  const older = coalesceEntry.replaced(entry.child, entry.kind, queued);
  for (const e of older) st.supersede.run(at, entry.manager, e.id);
  const incoming = {
    kind: entry.kind,
    waking: entry.waking,
    idleWoke: entry.idleWoke === true,
    operatorPushed: entry.operatorPushed === true,
    stuckExempt: entry.stuckExempt === true,
    history: '',
    supersedes: [],
    failures: 0,
    arrivedAt: at,
    createdAt: at,
    progress: entry.digest === 'progress' ? ('waiting' as const) : null,
  };
  const { woke, ...merged } = mergedRow(coalesceEntry.merge(incoming, older));
  const row = {
    manager: entry.manager,
    id: entry.id,
    child: entry.child,
    kind: entry.kind,
    state: 'queued',
    text: entry.text,
    reply_seq: entry.replySeq ?? null,
    ask_id: entry.askId ?? null,
    operator: entry.operator ?? null,
    also: entry.also === undefined || entry.also.length === 0 ? null : JSON.stringify(entry.also),
    wake_seq: null,
    created_at: at,
    updated_at: at,
    batch: entry.digest === 'batch' ? (entry.batch ?? 0) : null,
    ...merged,
    idle: (entry.idle === true ? 1 : 0) | woke || null,
  };
  st.insert.run(row);
  return inboxRow(row);
};

// An entry back in `queued`: a newer queued entry it would supersede absorbs it instead, so the
// child still has one queued state entry (§ 7), keeping its failures and arrival for § 10.
const requeue = (st: Statements, back: InboxEntry, at: string): void => {
  const queued = listed(st.list.all(back.manager, '["queued"]'));
  const newer = coalesceEntry
    .replacing(back.child, back.kind, queued)
    .find((e) => e.id !== back.id);
  if (newer === undefined) return;
  const merged = mergedRow(coalesceEntry.merge(newer, [back]));
  st.absorb.run({ ...merged, manager: back.manager, id: newer.id, updated_at: at });
  st.supersede.run(at, back.manager, back.id);
};

// The newest of `group` (oldest first) absorbs the older ones it replaces; those it can't (a late
// `idle` never replaces a report) settle among themselves the same way.
const absorbNewest = (st: Statements, group: readonly InboxEntry[], at: string): void => {
  const survivor = group.at(-1);
  if (survivor === undefined || group.length < 2) return;
  const rest = group.slice(0, -1);
  const older = rest.filter((e) => coalesceEntry.replaces(survivor.kind, e.kind));
  if (older.length > 0) {
    const merged = mergedRow(coalesceEntry.merge(survivor, older));
    st.absorb.run({ ...merged, manager: survivor.manager, id: survivor.id, updated_at: at });
    for (const e of older) st.supersede.run(at, e.manager, e.id);
  }
  absorbNewest(
    st,
    rest.filter((e) => !older.includes(e)),
    at,
  );
};

// A moved entry (§ 15) meets the heir's queued entries for its child: of those it coalesces with,
// either way, the newest (creation, then row order) survives and absorbs the rest, whichever
// inbox each came from, so an older `done` already there never hides a newer `blocked`.
const coalesceMoved = (st: Statements, moved: InboxEntry, at: string): void => {
  const queued = listed(st.list.all(moved.manager, '["queued"]'));
  const { replaced, replacing } = coalesceEntry;
  const kin = new Set([
    ...replaced(moved.child, moved.kind, queued),
    ...replacing(moved.child, moved.kind, queued),
  ]);
  const group = queued.filter((e) => kin.has(e));
  absorbNewest(
    st,
    group.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt)),
    at,
  );
};

const unidle = (
  db: DatabaseSync,
  st: ReturnType<typeof overrideStatements>,
  at: string,
  child: string,
) => {
  atomically(db, () => {
    st.dropIdle.run(at, child);
    st.clearIdle.run(at, child);
    st.markStale.run(at, child);
  });
};

// An entry back in `queued` that went stale in flight (`unidle`): a late `idle` is dropped, any
// other loses the flag; then it coalesces (`requeue`).
const back = (
  st: Statements & ReturnType<typeof overrideStatements>,
  e: InboxEntry,
  at: string,
) => {
  const [fresh = e] = listed(st.unstale.all(at, e.manager, e.id));
  if (fresh.state === 'queued') requeue(st, fresh, at);
};

// § 15's move of `from`'s open inbox to `to`. One gone stale in flight comes back as `settle`
// brings it back (`back`): a late `idle` dropped, any other unflagged.
const moveAll = (
  st: Statements & ReturnType<typeof overrideStatements>,
  at: string,
  from: string,
  to: string,
) => {
  const moved = listed(st.move.all(to, at, from));
  st.dropAll.run(at, from);
  const kept = moved.map((e) => listed(st.unstale.all(at, e.manager, e.id))[0] ?? e);
  const queued = kept.filter((e) => e.state === 'queued');
  for (const e of queued) coalesceMoved(st, e, at);
  return queued;
};

// The entries bound to the wake, settled by how its turn ended; those delivered are returned.
const settle = (
  st: Statements,
  at: string,
  w: { manager: string; wakeSeq: number; outcome: WakeOutcome },
): InboxEntry[] => {
  const settled = listed(st[w.outcome].all(at, w.manager, w.wakeSeq));
  for (const e of settled) if (e.state === 'queued') back(st, e, at);
  return settled.filter((e) => e.state === 'delivered');
};

const release = (st: Statements, at: string, child: string | null, pushed: boolean): void => {
  st.release.run(pushed ? 1 : 0, at, at, child, child);
};

// § 6's progress flush, and G3's pruning at a start and when a session is deleted.
const flushAndCleanup = (
  st: Statements,
  stamp: () => string,
): Pick<InboxStore, 'progressDue' | 'prune' | 'purge'> => ({
  progressDue: (manager) => {
    st.progressDue.run(stamp(), manager);
  },
  prune: (before) => Number(st.prune.run(before.toISOString()).changes),
  purge: (session) => {
    st.purge.run(session, session);
  },
});

export const createInboxStore = (db: DatabaseSync, now: () => Date): InboxStore => {
  const st = { ...statements(db), ...overrideStatements(db) };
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
    start: (manager, ids, emit) =>
      atomically(db, () => {
        const at = stamp();
        const moved = ids.flatMap((id) => listed(st.start.all(at, manager, id)));
        if (moved.length === 0) return [];
        const wakeSeq = emit(moved);
        for (const e of moved) {
          st.bind.run(wakeSeq, manager, e.id);
          e.wakeSeq = wakeSeq;
        }
        return moved;
      }),
    failQueued: (manager, ids) => {
      atomically(db, () => {
        for (const id of ids) st.failQueued.run(stamp(), manager, id);
      });
    },
    settle: (manager, wakeSeq, outcome) =>
      atomically(db, () => settle(st, stamp(), { manager, wakeSeq, outcome })),
    find: (manager, id) => {
      const row = st.find.get(manager, id);
      return row === undefined ? null : inboxRow(row);
    },
    demote: (child) => listed(st.demote.all(stamp(), child)),
    escalate: (manager, id) => Number(st.escalate.run(stamp(), manager, id).changes) > 0,
    dropAsk: (askId) => listed(st.dropAsk.all(stamp(), askId)),
    drop: (manager, id) => Number(st.drop.run(stamp(), manager, id).changes) > 0,
    about: (child) => listed(st.about.all(child)),
    move: (from, to) => atomically(db, () => moveAll(st, stamp(), from, to)),
    release: (child, pushed) => {
      release(st, stamp(), child, pushed);
    },
    unidle: (child) => {
      unidle(db, st, stamp(), child);
    },
    ...flushAndCleanup(st, stamp),
  };
};
