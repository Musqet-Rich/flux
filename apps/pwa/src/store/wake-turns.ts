import type { LogFold } from './log-fold.ts';
import { logFold } from './log-fold.ts';

// The turns a wake started (ADR 0042 § 7, Rendering), as spans of the main chat's seqs, for the
// timeline to fold behind one "Woke for N" row (components/fold-wake-turns.ts). A wake turn is
// one whose `turn.started` lists only `wake` (a `self` beside it is ignored, § 4); one that also
// lists `operator` took the operator's message and is theirs from the start. Its span opens at
// the first row that led to it: a `wake` audit row or a message logged while no turn ran (a
// write at idle is what starts the next turn, so a wake-only turn's are the wake's), or a write
// it lists as taken. It runs to the operator's first message, or past the `session.state` that
// ends the turn. A `wake` logged inside a running turn rode along with it and opens nothing. N
// is the entries the `wake` rows since the last turn delivered; null when none was logged.

export interface WakeTurn {
  // The `turn.started` seq, the span's key: never a row's, since that event is not drawn.
  seq: number;
  from: number;
  // The first seq after the span, null while it is still open.
  until: number | null;
  entries: number | null;
}

export interface WakeTurns {
  turns: WakeTurn[];
  open: WakeTurn | null;
  inTurn: boolean;
  // Since the last turn started, while no turn ran: the first wake row or message, and the
  // wake rows' entries.
  first: number | null;
  entries: number | null;
}

const wakeOnly = (provenance: string[] | undefined): boolean => {
  const sources = (provenance ?? []).filter((source) => source !== 'self');
  return sources.length > 0 && sources.every((source) => source === 'wake');
};

const close = (acc: WakeTurns, until: number): WakeTurns => {
  if (acc.open !== null) acc.open.until = until;
  return { ...acc, open: null };
};

const fold: LogFold<WakeTurns> = {
  init: () => ({ turns: [], open: null, inTurn: false, first: null, entries: null }),
  step: (acc, event) => {
    if (event.parent !== undefined) return acc;
    if (logFold.isOf(event, 'session.state')) {
      const inTurn = event.payload.state === 'running' || event.payload.state === 'waiting_user';
      const next = inTurn || acc.open === null ? acc : close(acc, event.seq + 1);
      return next.inTurn === inTurn ? next : { ...next, inTurn };
    }
    if (logFold.isOf(event, 'wake') && !acc.inTurn) {
      const entries = (acc.entries ?? 0) + event.payload.entries.length;
      return { ...acc, first: acc.first ?? event.seq, entries };
    }
    if (logFold.isOf(event, 'msg.user')) {
      if (acc.open !== null) return close(acc, event.seq);
      return acc.inTurn || acc.first !== null ? acc : { ...acc, first: event.seq };
    }
    if (!logFold.isOf(event, 'turn.started')) return acc;
    const next = { ...close(acc, event.seq), first: null, entries: null };
    if (!wakeOnly(event.payload.provenance)) return next;
    const writes = event.payload.writes ?? [];
    const from = Math.min(event.seq, acc.first ?? event.seq, ...writes);
    const turn = { seq: event.seq, from, until: null, entries: acc.entries };
    next.turns.push(turn);
    return { ...next, open: turn };
  },
};

export const wakeTurns: { fold: typeof fold } = { fold };
