import { guards } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import type { AttachedRecord } from './supervisor-types.ts';

// What a nudge sequence (ADR 0042 § 20) must keep across a daemon restart: the step it is on,
// whether its compaction landed, the writes it holds and who sent each, the per-session flag
// that lets the operator's next send skip the nudge once, and the seq ranges of its nudge and
// compact turns, which `flux_read` skips so a reader still gets the last real reply.

// `nudge` and `compact` are the sequence's own steps; `deliver` runs after the compaction step
// ended, until the held writes have gone out.
export type SequencePhase = 'nudge' | 'compact' | 'deliver';

export interface SequenceRow {
  phase: SequencePhase;
  landed: boolean;
}

// Who sent a held write: the operator, a manager (its session id), a wake (ADR 0042 § 4), a change
// to a PR the session is subscribed to (ADR 0063 § 7), a local script's message (ADR 0059), an
// update's to a child that resumes itself (ADR 0048 § 6), or anything else.
export type Sender =
  | { kind: 'operator' }
  | { kind: 'manager'; manager: string }
  | { kind: 'other' }
  | { kind: 'wake' }
  | { kind: 'pr' }
  | { kind: 'script' }
  | { kind: 'update' };

// A held write or slash command, logged as its `msg.user` (with `deferred`) when it arrived;
// `prompt` is what the agent is sent, already rendered, and `files` the attachments it carries.
export interface HeldWrite {
  seq: number;
  sender: Sender;
  kind: 'write' | 'command';
  prompt: string;
  files: AttachedRecord[];
}

export interface HeldStore {
  sequence: (session: string) => SequenceRow | null;
  setSequence: (session: string, row: SequenceRow | null) => void;
  // Oldest first.
  held: (session: string) => HeldWrite[];
  hold: (session: string, write: HeldWrite) => void;
  // One held write delivered; `release` drops every one.
  unhold: (session: string, seq: number) => void;
  release: (session: string) => void;
  // Every session with a sequence or a held write.
  sessions: () => string[];
  skipNudge: (session: string) => boolean;
  setSkipNudge: (session: string, on: boolean) => void;
  addSkip: (session: string, from: number, to: number) => void;
  skips: (session: string) => [number, number][];
}

const senderText = (sender: Sender): string =>
  sender.kind === 'manager' ? `manager:${sender.manager}` : sender.kind;

const senderOf = (text: string): Sender => {
  if (text === 'operator') return { kind: 'operator' };
  if (text === 'wake') return { kind: 'wake' };
  if (text === 'pr') return { kind: 'pr' };
  if (text === 'script') return { kind: 'script' };
  if (text === 'update') return { kind: 'update' };
  return text.startsWith('manager:')
    ? { kind: 'manager', manager: text.slice('manager:'.length) }
    : { kind: 'other' };
};

const { isRecord, isString, isInteger, isArrayOf } = guards;

const isAttached = (v: unknown): v is AttachedRecord =>
  isRecord(v) &&
  isString(v['id']) &&
  isString(v['name']) &&
  isString(v['mime']) &&
  isInteger(v['size']) &&
  isString(v['path']);

const filesOf = (text: string): AttachedRecord[] => {
  try {
    const parsed: unknown = JSON.parse(text);
    return isArrayOf(parsed, isAttached) ? parsed : [];
  } catch {
    return [];
  }
};

const toWrite = (row: Record<string, unknown>): HeldWrite => ({
  seq: Number(row['seq']),
  sender: senderOf(String(row['sender'])),
  kind: row['kind'] === 'command' ? 'command' : 'write',
  prompt: String(row['prompt']),
  files: filesOf(String(row['files'])),
});

const phaseOf = (value: unknown): SequencePhase =>
  value === 'compact' || value === 'deliver' ? value : 'nudge';

const statements = (db: DatabaseSync) => ({
  sequence: db.prepare('SELECT phase, landed FROM context_sequences WHERE session = ?'),
  setSequence: db.prepare(
    'INSERT INTO context_sequences (session, phase, landed) VALUES (?, ?, ?) ON CONFLICT (session) DO UPDATE SET phase = excluded.phase, landed = excluded.landed',
  ),
  endSequence: db.prepare('DELETE FROM context_sequences WHERE session = ?'),
  held: db.prepare('SELECT * FROM held_writes WHERE session = ? ORDER BY seq'),
  hold: db.prepare(
    'INSERT OR REPLACE INTO held_writes (session, seq, sender, kind, prompt, files) VALUES (?, ?, ?, ?, ?, ?)',
  ),
  release: db.prepare('DELETE FROM held_writes WHERE session = ?'),
  unhold: db.prepare('DELETE FROM held_writes WHERE session = ? AND seq = ?'),
  sessions: db.prepare(
    'SELECT session FROM context_sequences UNION SELECT session FROM held_writes ORDER BY session',
  ),
  skipNudge: db.prepare('SELECT skip_nudge FROM sessions WHERE session = ?'),
  setSkipNudge: db.prepare('UPDATE sessions SET skip_nudge = ? WHERE session = ?'),
  addSkip: db.prepare('INSERT INTO context_skips (session, from_seq, to_seq) VALUES (?, ?, ?)'),
  skips: db.prepare(
    'SELECT from_seq, to_seq FROM context_skips WHERE session = ? ORDER BY from_seq',
  ),
});

export const createHeldStore = (db: DatabaseSync): HeldStore => {
  const st = statements(db);
  return {
    sequence: (session) => {
      const row = st.sequence.get(session);
      return row === undefined
        ? null
        : { phase: phaseOf(row['phase']), landed: row['landed'] === 1 };
    },
    setSequence: (session, row) => {
      if (row === null) st.endSequence.run(session);
      else st.setSequence.run(session, row.phase, row.landed ? 1 : 0);
    },
    held: (session) => st.held.all(session).map((row) => toWrite(row)),
    hold: (session, w) => {
      st.hold.run(session, w.seq, senderText(w.sender), w.kind, w.prompt, JSON.stringify(w.files));
    },
    unhold: (session, seq) => {
      st.unhold.run(session, seq);
    },
    release: (session) => {
      st.release.run(session);
    },
    sessions: () => st.sessions.all().map((row) => String(row['session'])),
    skipNudge: (session) => st.skipNudge.get(session)?.['skip_nudge'] === 1,
    setSkipNudge: (session, on) => {
      st.setSkipNudge.run(on ? 1 : null, session);
    },
    addSkip: (session, from, to) => {
      st.addSkip.run(session, from, to);
    },
    skips: (session) =>
      st.skips
        .all(session)
        .map((row): [number, number] => [Number(row['from_seq']), Number(row['to_seq'])]),
  };
};
