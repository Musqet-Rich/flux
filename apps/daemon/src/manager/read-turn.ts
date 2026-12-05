import type { FluxEvent, SessionState } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { EventLog } from '../create-event-log.ts';
import type { Sender } from '../create-held-store.ts';
import type { SessionRecord } from '../create-session-store.ts';
import type { WriteRef } from '../supervisor-types.ts';
import type { ManagerControlOptions } from './manager-types.ts';

// What a target is doing as a manager reads it (ADR 0046): its state, the writes its turn is on,
// the writes held while it compacts or queued behind the turn, and its last real reply, marked as
// answering the turn before when a newer message has come since. Without these a read taken just
// after a send could show nothing new and the previous answer while the worker was already on the
// new message: a write held through a nudge and compaction (ADR 0042 § 20) falls out of the
// digest's window behind the skipped rows of those turns, and nothing said the turn was running.

// The newest assistant message rides along with the digest, unclipped up to this many characters:
// it is usually the turn's report, the part a manager most needs, and the 120-character line
// clip cuts it off.
const lastReplyCap = 20_000;

export interface PendingWrite {
  seq: number;
  // The sender as turn provenance names it: `operator`, `manager:<session>`, `wake` or `self`.
  from: string;
  why: 'held' | 'queued';
}

export interface TurnRead {
  state: SessionState;
  turn: WriteRef[];
  pending: PendingWrite[];
}

const sourceOf = (sender: Sender): string => {
  if (sender.kind === 'manager') return `manager:${sender.manager}`;
  return sender.kind === 'other' ? 'self' : sender.kind;
};

// A source as a reader names it; `self` is the box's own send (a nudge or compaction step).
const named = (source: string): string => {
  if (source.startsWith('manager:')) return `manager ${source.slice('manager:'.length)}`;
  return source === 'self' ? 'flux' : source;
};

// A held write is logged with `deferred` when it arrives: someone outside the sequence sent it, so
// a read shows it even when it lands inside a skipped nudge or compact range.
const heldRow = (event: FluxEvent): boolean =>
  fluxEvent.isKnown(event) && event.type === 'msg.user' && event.payload.deferred === true;

// A supervisor is asked only for a session that may have an agent: an archived or ended one has
// no turn, and asking would make a fresh supervisor for it. A held write the agent was sent but
// has not taken yet is the turn's, not held.
const of = (options: ManagerControlOptions, target: SessionRecord): TurnRead => {
  const live = !target.archived && target.state !== 'ended';
  const writes = live ? options.supervisor(target).inFlight() : { turn: [], queued: [] };
  const onTurn = new Set(writes.turn.map((w) => w.seq));
  const held = (options.held?.held(target.session) ?? [])
    .filter((w) => !onTurn.has(w.seq))
    .map((w): PendingWrite => ({ seq: w.seq, from: sourceOf(w.sender), why: 'held' }));
  const queued = writes.queued.map((w): PendingWrite => ({
    seq: w.seq,
    from: w.source,
    why: 'queued',
  }));
  return { state: target.state, turn: writes.turn, pending: [...held, ...queued] };
};

const ago = (ts: string, now: number): string => {
  const seconds = Math.max(0, Math.floor((now - Date.parse(ts)) / 1000));
  if (seconds < 60) return `${String(seconds)}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${String(minutes)}m ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${String(hours)}h ago` : `${String(Math.floor(hours / 24))}d ago`;
};

// When a write reached the agent: the start of the turn that took it, or, for a write folded into
// a running turn, when it was logged, since it was sent as it arrived.
const deliveredAt = (log: EventLog, session: string, seq: number): string | undefined => {
  const started = log.lastOfType(session, 'turn.started');
  const known = started !== null && fluxEvent.isKnown(started) && started.type === 'turn.started';
  if (known && started.payload.writes?.includes(seq) === true) return started.ts;
  return log.read(session, seq - 1, 1).events.at(0)?.ts;
};

const onLine = (log: EventLog, session: string, w: WriteRef, now: number): string => {
  const at = deliveredAt(log, session, w.seq);
  const when = at === undefined ? '' : `, delivered ${ago(at, now)}`;
  return `message ${String(w.seq)} from ${named(w.source)}${when}`;
};

const pendingLine = (w: PendingWrite): string => {
  const why = w.why === 'held' ? 'held while it compacts' : 'queued behind the turn';
  return `${why}: message ${String(w.seq)} from ${named(w.from)}`;
};

// The digest's opening lines, each ending in a newline.
const lines = (log: EventLog, target: SessionRecord, read: TurnRead, now: number): string => {
  const busy = read.state === 'running' || read.state === 'waiting_user';
  const on = read.turn.map((w) => onLine(log, target.session, w, now)).join('; ');
  const doing = read.turn.length > 0 ? `, on ${on}` : busy ? ', on a turn no write started' : '';
  const archived = target.archived ? ' (archived)' : '';
  const head = `state: ${read.state}${archived}${doing}`;
  return [head, ...read.pending.map((w) => pendingLine(w))].map((l) => `${l}\n`).join('');
};

// What a digest with no lines left says: the state, not "no recent activity".
const empty = (read: TurnRead): string => `(no new activity; the session is ${read.state})`;

// The newest assistant message outside the nudge and compact turns (ADR 0042 § 20): the reply to
// a nudge is the agent's notes about itself, not its last real reply.
const lastReal = (
  log: EventLog,
  target: string,
  skipped: (seq: number) => boolean,
): FluxEvent | null => {
  const event = log.lastOfType(target, 'msg.assistant');
  if (event === null || !skipped(event.seq)) return event;
  let found: FluxEvent | null = null;
  let since = 0;
  for (;;) {
    const page = log.read(target, since);
    for (const e of page.events) if (e.type === 'msg.assistant' && !skipped(e.seq)) found = e;
    const last = page.events.at(-1);
    if (page.complete || last === undefined) return found;
    since = last.seq;
  }
};

// The newest message after `after` that a read shows: one the box sent itself in a skipped turn
// is not a message the reply could be answering.
const newerUser = (
  log: EventLog,
  target: string,
  after: number,
  skipped: (seq: number) => boolean,
): number | null => {
  const rows = log.typedSince(target, after, ['msg.user']);
  return rows.findLast((e) => !skipped(e.seq) || heldRow(e))?.seq ?? null;
};

const lastReply = (log: EventLog, target: string, skipped: (seq: number) => boolean): string => {
  const event = lastReal(log, target, skipped);
  if (event === null || !fluxEvent.isKnown(event) || event.type !== 'msg.assistant') return '';
  const text = event.payload.text;
  const body =
    text.length > lastReplyCap
      ? `${text.slice(0, lastReplyCap)}\n… (${String(text.length - lastReplyCap)} more characters)`
      : text;
  const newer = newerUser(log, target, event.seq, skipped);
  const before = newer === null ? '' : `, before the current message seq ${String(newer)}`;
  return `\n\nlast assistant message (seq ${String(event.seq)}${before}, in full):\n${body}`;
};

export const readTurn: {
  of: typeof of;
  lines: typeof lines;
  empty: typeof empty;
  heldRow: typeof heldRow;
  lastReply: typeof lastReply;
} = { of, lines, empty, heldRow, lastReply };
