import type { EventPayloads, FluxEvent } from '@flux/protocol';

import type { LogFold } from './log-fold.ts';
import { logFold } from './log-fold.ts';

// The turns a wake started (ADR 0042 § 7, Rendering), as spans of the main chat's seqs, for the
// timeline to fold behind one "Woke for N" row (components/fold-wake-turns.ts). A wake turn is
// one whose `turn.started` lists only `wake` (a `self` beside it is ignored, § 4); one that also
// lists `operator` took the operator's message and is theirs from the start.
//
// A span opens at the turn's own `writes` (the wake text) or its `wake` row, whichever came
// first, but never at or before the previous turn's boundary (its `turn.started`, or the
// `session.state` that ended it), so it can't reach back over another turn's rows. It ends at
// the operator's first action (a message the turn did not take, or an answer to an ask), or past
// the `session.state` that ends the turn. N counts the `wake` rows the turn consumed: those logged
// since that boundary, and those logged inside the turn before it that one of its writes came
// after; null when none was. A message that cut a wake turn's span and that a later wake turn
// then lists as its write was that later wake's text, not the operator's: the cut span is
// restored, with any notify logged after the cut.

export interface WakeTurn {
  // The `turn.started` seq, the span's key: never a row's, since that event is not drawn.
  seq: number;
  from: number;
  // The first seq after the span, null while it is still open.
  until: number | null;
  entries: number | null;
  // The messages the span may fold: the turn's writes, and a later wake's text logged inside it.
  writes: number[];
  // A top-level `notify` was logged inside the span.
  notified: boolean;
}

interface WakeRow {
  seq: number;
  entries: number;
}

interface Cut {
  turn: WakeTurn;
  by: number;
  // Where its turn went on to end, null while it runs on.
  end: number | null;
  // A top-level `notify` was logged after the cut, before that end.
  notified: boolean;
}

export interface WakeTurns {
  turns: WakeTurn[];
  open: WakeTurn | null;
  boundary: number;
  // Wake rows no turn has consumed yet: those logged since the last turn started.
  wakes: WakeRow[];
  // A wake turn's span cut by a message no turn had listed yet.
  cut: Cut | null;
  // Changes whenever `turns` or one of them changes, so a reader copies only then. Drawn from
  // one counter for every fold, so two sessions' folds, or a log refolded after a reconnect,
  // never share a value.
  version: number;
}

let versions = 0;
const nextVersion = (): number => {
  versions += 1;
  return versions;
};

const wakeOnly = (provenance: string[] | undefined): boolean => {
  const sources = (provenance ?? []).filter((source) => source !== 'self');
  return sources.length > 0 && sources.every((source) => source === 'wake');
};

// The open span ends at `until`, or, already cut, its turn's end is noted for a restore.
const close = (acc: WakeTurns, until: number, by: number | null): WakeTurns => {
  if (acc.open === null) {
    if (acc.cut !== null) acc.cut.end ??= until;
    return acc;
  }
  acc.open.until = until;
  const cut = by === null ? null : { turn: acc.open, by, end: null, notified: false };
  return { ...acc, open: null, cut, version: nextVersion() };
};

const ending = (event: FluxEvent): boolean =>
  logFold.isOf(event, 'session.state') &&
  event.payload.state !== 'running' &&
  event.payload.state !== 'waiting_user';

const isOperator = (acc: WakeTurns, event: FluxEvent): boolean =>
  event.type === 'ask.answered' ||
  event.type === 'manager.answered' ||
  (event.type === 'msg.user' && !(acc.open?.writes.includes(event.seq) ?? false));

const start = (acc: WakeTurns, seq: number, payload: EventPayloads['turn.started']): WakeTurns => {
  const writes = payload.writes ?? [];
  // A wake row logged since the boundary leads to this turn; one logged inside the turn before
  // does if this turn took a write logged after it, its wake text.
  const consumed = acc.wakes.filter(
    (wake) => wake.seq > acc.boundary || writes.some((write) => write > wake.seq),
  );
  const ended = { ...close(acc, seq, null), wakes: [], boundary: seq, cut: null };
  if (!wakeOnly(payload.provenance)) return ended;
  if (acc.cut !== null && writes.includes(acc.cut.by)) {
    acc.cut.turn.until = acc.cut.end ?? seq;
    acc.cut.turn.writes.push(acc.cut.by);
    acc.cut.turn.notified ||= acc.cut.notified;
  }
  const firsts = [...writes, ...consumed.map((wake) => wake.seq)];
  const after = firsts.filter((first) => first > acc.boundary);
  const turn: WakeTurn = {
    seq,
    from: Math.min(seq, ...after),
    until: null,
    entries: consumed.length === 0 ? null : consumed.reduce((n, wake) => n + wake.entries, 0),
    writes: [...writes],
    notified: false,
  };
  return { ...ended, turns: [...ended.turns, turn], open: turn, version: nextVersion() };
};

// A top-level notify, or a `report` (ADR 0063 § 4, which replaces it), marks the open span, or the cut one while its turn runs on, for a restore.
const notified = (acc: WakeTurns): WakeTurns => {
  if (acc.open === null) {
    if (acc.cut !== null && acc.cut.end === null) acc.cut.notified = true;
    return acc;
  }
  if (acc.open.notified) return acc;
  acc.open.notified = true;
  return { ...acc, version: nextVersion() };
};

const fold: LogFold<WakeTurns> = {
  init: () => ({
    turns: [],
    open: null,
    boundary: 0,
    wakes: [],
    cut: null,
    version: nextVersion(),
  }),
  step: (acc, event) => {
    if (event.parent !== undefined) return acc;
    if (logFold.isOf(event, 'turn.started')) return start(acc, event.seq, event.payload);
    if (logFold.isOf(event, 'wake')) {
      const wake = { seq: event.seq, entries: event.payload.entries.length };
      return { ...acc, wakes: [...acc.wakes, wake] };
    }
    if (ending(event)) return { ...close(acc, event.seq + 1, null), boundary: event.seq };
    if (isOperator(acc, event))
      return close(acc, event.seq, event.type === 'msg.user' ? event.seq : null);
    if (event.type === 'notify' || event.type === 'report') return notified(acc);
    return acc;
  },
};

export const wakeTurns: { fold: typeof fold } = { fold };
