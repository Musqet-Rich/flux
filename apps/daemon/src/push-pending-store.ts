import { guards } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import { boxPushSeq } from './box-push-seq.ts';

// The "needs you" pushes waiting on the operator (ADR 0060 § 2, ADR 0061 § 3.3), in
// `push_pending`: one row per session and item seq. This build writes only `held`, a push that
// fell due inside quiet hours or a mute and waits for them to end. `push` (held while the operator
// was active) and `reminder` are read so an older build's rows still parse; the schedule drops
// both unsent, since no agent chose them. A row is dropped before its push is sent, so a restart
// never sends one twice.

export type PendingStep = 'push' | 'held' | 'reminder';

// create-notifier.ts's push and class, spelled out here so the stores need nothing of it.
type PushClass = 'needs' | 'progress';
interface PushMessage {
  session: string;
  type: string;
  summary: string;
}

export interface PendingPush {
  session: string;
  seq: number;
  cls: PushClass;
  // Epoch ms.
  arrived: number;
  due: number;
  step: PendingStep;
  message: PushMessage;
  // The agent chose it (create-notifier.ts `ScheduledPush`). Kept in the message's JSON, so the
  // table needs no new column; a row from an older build has none, so counts as not chosen.
  chosen?: true;
}

export interface PushPendingStore {
  // Adds the item, or moves it on to its next step.
  put: (item: PendingPush) => void;
  drop: (session: string, seq: number) => void;
  // Every pending item of the session goes; true when there was one.
  dropSession: (session: string) => boolean;
  // The session's held pushes the agent chose go, a box notice's stay; true when there was one.
  dropChosen: (session: string) => boolean;
  // The items due at `at`, the earliest first.
  due: (at: number) => PendingPush[];
}

const { isInteger, isOneOf, isRecord, isString } = guards;

const classes: readonly PushClass[] = ['needs', 'progress'];

// An older build's `urgent` row (ADR 0060's urgent blocked, gone with `flux_notify`, ADR 0063
// slice 9) reads as `needs`, so it still waits out quiet hours rather than being lost.
const classOf = (cls: unknown): PushClass | null =>
  cls === 'urgent' ? 'needs' : isOneOf(cls, classes) ? cls : null;
const steps: readonly PendingStep[] = ['push', 'held', 'reminder'];

const messageOf = (text: string): { message: PushMessage; chosen: boolean } | null => {
  try {
    const v: unknown = JSON.parse(text);
    if (!isRecord(v)) return null;
    const { session, type, summary, chosen } = v;
    return isString(session) && isString(type) && isString(summary)
      ? { message: { session, type, summary }, chosen: chosen === true }
      : null;
  } catch {
    return null;
  }
};

// A row this build cannot read (hand-edited, or from a later shape) is none: it is dropped, so it
// never pushes.
const rowOf = (row: Record<string, unknown>): PendingPush | null => {
  const { session, seq, arrived, due, step, message } = row;
  const cls = classOf(row['class']);
  if (!isString(session) || !isInteger(seq, boxPushSeq) || cls === null) return null;
  if (!isInteger(arrived) || !isInteger(due) || !isOneOf(step, steps)) return null;
  const parsed = isString(message) ? messageOf(message) : null;
  if (parsed === null) return null;
  const item = { session, seq, cls, arrived, due, step, message: parsed.message };
  return parsed.chosen ? { ...item, chosen: true } : item;
};

export const pushPendingStore = (db: DatabaseSync): PushPendingStore => {
  const put = db.prepare(
    `INSERT OR REPLACE INTO push_pending (session, seq, class, arrived, due, step, message)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const drop = db.prepare('DELETE FROM push_pending WHERE session = ? AND seq = ?');
  const dropSession = db.prepare('DELETE FROM push_pending WHERE session = ?');
  // Chosen only when the mark is JSON `true`, as `messageOf` reads it. CASE keeps a malformed
  // message, which `json_type` would throw on, from failing the delete.
  const dropChosen = db.prepare(
    `DELETE FROM push_pending WHERE session = ?
       AND CASE WHEN json_valid(message) THEN json_type(message, '$.chosen') END = 'true'`,
  );
  const due = db.prepare('SELECT * FROM push_pending WHERE due <= ? ORDER BY due, rowid');
  return {
    put: (p) => {
      const message = JSON.stringify(
        p.chosen === true ? { ...p.message, chosen: true } : p.message,
      );
      put.run(p.session, p.seq, p.cls, p.arrived, p.due, p.step, message);
    },
    drop: (session, seq) => {
      drop.run(session, seq);
    },
    dropSession: (session) => dropSession.run(session).changes > 0,
    dropChosen: (session) => dropChosen.run(session).changes > 0,
    due: (at) =>
      due.all(at).flatMap((row) => {
        const item = rowOf(row);
        if (item === null) drop.run(String(row['session']), Number(row['seq']));
        return item === null ? [] : [item];
      }),
  };
};
