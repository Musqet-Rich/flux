import type { FluxEvent, SessionState } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { EventLog } from '../create-event-log.ts';
import type { Sender } from '../create-held-store.ts';
import type { SessionRecord } from '../create-session-store.ts';
import type { StepRef, WriteRef } from '../supervisor-types.ts';
import type { ManagerControlOptions } from './manager-types.ts';

// What a target is doing as a manager reads it (ADR 0046): its state, the writes its turn is on
// or the sequence's step it is on, the writes held while it compacts, queued behind the turn or
// waiting for one, and its last real reply, marked when a newer message has come since. Without
// these a read taken just after a send could show nothing new and the previous answer while the
// worker was already on the new message: a write held through a nudge and compaction (ADR 0042
// § 20) falls out of the digest's window behind the skipped rows of those turns, and nothing said
// the turn was running.

// The newest assistant message rides along with the digest, unclipped up to this many characters:
// it is usually the turn's report, the part a manager most needs, and the 120-character line
// clip cuts it off.
const lastReplyCap = 20_000;

// A write not yet on a turn: held while the session compacts, queued behind the running turn, or
// waiting for a turn when none runs (one sent as a turn ended, which the harness may yet run).
export interface WaitingWrite {
  seq: number;
  // The sender as turn provenance names it: `operator`, `manager:<session>`, `wake` or `self`.
  from: string;
  why: 'held' | 'queued' | 'waiting';
  // The sequence's step (ADR 0042 § 20) waiting behind a turn the harness started, by its row.
  step?: StepRef['kind'];
}

export interface TurnRead {
  state: SessionState;
  turn: WriteRef[];
  step?: StepRef;
  pending: WaitingWrite[];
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

const busy = (state: SessionState): boolean => state === 'running' || state === 'waiting_user';

// A supervisor is asked only for a session that may have an agent: an archived or ended one has
// no turn, and asking would make a fresh supervisor for it. A held write the agent was sent but
// has not taken yet is the turn's, not held.
const of = (options: ManagerControlOptions, target: SessionRecord): TurnRead => {
  const live = !target.archived && target.state !== 'ended';
  const writes = live ? options.supervisor(target).inFlight() : { turn: [], queued: [] };
  const why = busy(target.state) ? 'queued' : 'waiting';
  const onTurn = new Set(writes.turn.map((w) => w.seq));
  const held = (options.held?.held(target.session) ?? [])
    .filter((w) => !onTurn.has(w.seq))
    .map((w): WaitingWrite => ({ seq: w.seq, from: sourceOf(w.sender), why: 'held' }));
  const queued = writes.queued.map((w): WaitingWrite => ({ seq: w.seq, from: w.source, why }));
  const { step } = writes;
  const on = step === undefined ? {} : { step };
  // A step queued behind the turn waits like a write, listed first, its row the step's own.
  const from = step?.manager === undefined ? 'self' : `manager:${step.manager}`;
  const ahead: WaitingWrite[] =
    step?.queued === true ? [{ seq: step.seq, from, why, step: step.kind }] : [];
  return { state: target.state, turn: writes.turn, ...on, pending: [...ahead, ...held, ...queued] };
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

const whyText = {
  held: 'held while it compacts',
  queued: 'queued behind the turn',
  waiting: 'waiting for a turn',
} as const;

const waitingLine = (w: WaitingWrite): string => {
  const step = w.step === undefined ? '' : `${w.step} step, `;
  return `${whyText[w.why]}: ${step}message ${String(w.seq)} from ${named(w.from)}`;
};

// What the session is on: its turn's writes, else the sequence's step (sent with no write of its
// own), else a turn the harness started.
const doing = (log: EventLog, session: string, read: TurnRead, now: number): string => {
  if (read.turn.length > 0) {
    return `, on ${read.turn.map((w) => onLine(log, session, w, now)).join('; ')}`;
  }
  // A step queued behind the turn is not what the session is on: it is listed as waiting.
  const step = read.step?.queued === true ? undefined : read.step;
  if (step?.manager !== undefined)
    return `, on a compaction step (sent by manager ${step.manager})`;
  if (step !== undefined) return `, on flux's ${step.kind} step`;
  return busy(read.state) ? ', on a turn no write started' : '';
};

// The digest's opening lines, each ending in a newline.
const lines = (log: EventLog, target: SessionRecord, read: TurnRead, now: number): string => {
  const archived = target.archived ? ' (archived)' : '';
  const head = `state: ${read.state}${archived}${doing(log, target.session, read, now)}`;
  return [head, ...read.pending.map((w) => waitingLine(w))].map((l) => `${l}\n`).join('');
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

// The newest message after `after` still in play: not dropped unsent, not inside a skipped nudge
// or compact turn, and not the row of the step running now, whose range is not recorded yet.
const newerUser = (
  log: EventLog,
  target: string,
  after: number,
  skipped: (seq: number) => boolean,
  step: number | undefined,
): number | null => {
  const rows = log.typedSince(target, after, ['msg.user', 'write.dropped']);
  const dropped = new Set(
    rows.flatMap((e) =>
      fluxEvent.isKnown(e) && e.type === 'write.dropped' ? [e.payload.seq] : [],
    ),
  );
  const live = rows.filter(
    (e) => e.type === 'msg.user' && !skipped(e.seq) && !dropped.has(e.seq) && e.seq !== step,
  );
  return live.at(-1)?.seq ?? null;
};

// While a turn runs, the reply is labelled against the turn's first write: a reply after it is the
// turn's own. Otherwise a newer message still in play only says one came after the reply, since
// it may be queued, waiting or never taken (a crash), not an answer the reply missed.
const replyLabel = (
  log: EventLog,
  target: string,
  reply: number,
  read: TurnRead,
  skipped: (seq: number) => boolean,
): string => {
  const first = read.turn.at(0);
  if (first !== undefined) {
    return first.seq > reply ? `, before the current message seq ${String(first.seq)}` : '';
  }
  const newer = newerUser(log, target, reply, skipped, read.step?.seq);
  return newer === null ? '' : `, a newer message seq ${String(newer)} came after it`;
};

// The reply's turn was stopped, crashed or closed before its `turn.ended`, so the reply may be only
// as much as had streamed. Read from the log, since the session may have moved on; a turn with no
// row past the reply still runs.
const cutShort = (log: EventLog, target: string, reply: number): boolean => {
  for (const e of log.typedSince(target, reply, ['turn.ended', 'turn.started', 'session.state'])) {
    if (!fluxEvent.isKnown(e) || e.parent !== undefined) continue;
    if (e.type === 'turn.ended') return false;
    if (e.type === 'turn.started') return true;
    if (e.type === 'session.state' && (e.payload.state === 'idle' || e.payload.state === 'ended')) {
      return true;
    }
  }
  return false;
};

const lastReply = (
  log: EventLog,
  target: string,
  skipped: (seq: number) => boolean,
  read: TurnRead,
): string => {
  const event = lastReal(log, target, skipped);
  if (event === null || !fluxEvent.isKnown(event) || event.type !== 'msg.assistant') return '';
  const text = event.payload.text;
  const body =
    text.length > lastReplyCap
      ? `${text.slice(0, lastReplyCap)}\n… (${String(text.length - lastReplyCap)} more characters)`
      : text;
  const label = replyLabel(log, target, event.seq, read, skipped);
  const extent = cutShort(log, target, event.seq)
    ? 'its turn never finished, so it may be cut short'
    : 'in full';
  return `\n\nlast assistant message (seq ${String(event.seq)}${label}, ${extent}):\n${body}`;
};

export const readTurn: {
  of: typeof of;
  waitingLine: typeof waitingLine;
  lines: typeof lines;
  empty: typeof empty;
  lastReply: typeof lastReply;
} = { of, waitingLine, lines, empty, lastReply };
