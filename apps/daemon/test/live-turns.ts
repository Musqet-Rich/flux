import { turnProvenance } from '../src/turn-provenance.ts';
import type { RouterHarness, Send } from './router-harness.ts';

// A session's turns driven through the real turn-provenance module, as the supervisor drives it,
// so each `turn.started` carries the provenance and `writes` that `take` really produces. `folds`:
// Claude and pi fold a write sent mid-turn into the running turn; opencode (false) queues it.

export interface LiveTurns {
  // A write to an idle session: it starts a turn.
  open: (send: Send) => void;
  // A write while a turn runs: folded in, or queued for a turn of its own.
  write: (send: Send) => void;
  // A turn the harness starts by itself (a background task, or opencode's queued run).
  start: () => void;
  // A turn the box sends while the session is reported running: a nudge sequence's step.
  step: (send: Send) => void;
  // The running turn ends, and the session goes idle; `stepEnd` keeps it running (a sequence).
  end: () => void;
  stepEnd: () => void;
  // A nudge sequence's held writes (logged already, `held`) go out as one batch turn: to an idle
  // session, or (`deliverRunning`) while the sequence keeps it reported running.
  deliver: (held: Held[]) => void;
  deliverRunning: (held: Held[]) => void;
}

export interface Held {
  seq: number;
  from: Send['from'];
}

// The supervisor's moves, one each, over one session's provenance state.
const moves = (t: RouterHarness, session: string, folds: boolean) => {
  const ctx = { provenance: turnProvenance.fresh(folds) };
  const logStarted = (provenance: string[]): void => {
    const writes = [...turnProvenance.own(ctx)];
    t.append(
      session,
      'turn.started',
      writes.length === 0 ? { provenance } : { provenance, writes },
    );
  };
  const start = (): void => {
    t.setState(session, 'running');
    logStarted(turnProvenance.edge(ctx) ?? []);
  };
  const stepEnd = (): void => {
    turnProvenance.ended(ctx, false);
    t.append(session, 'turn.ended', {});
  };
  // Writes that start a turn (`starts`), or wait or fold in, as the supervisor's `deliver` tells it.
  const wrote = (held: Held[], starts: boolean): void => {
    const seqs = held.map((h) => h.seq);
    turnProvenance.wrote(
      ctx,
      held.map((h) => h.from),
      starts,
      false,
      seqs,
    );
  };
  const sent = (send: Send): Held[] => [{ seq: send(session), from: send.from }];
  // A turn the box sends while the session already shows running.
  const runningTurn = (): void => {
    logStarted(turnProvenance.sent(ctx));
  };
  return { start, stepEnd, wrote, sent, runningTurn };
};

export const liveTurns = (t: RouterHarness, session: string, folds = true): LiveTurns => {
  const { start, stepEnd, wrote, sent, runningTurn } = moves(t, session, folds);
  return {
    open: (send) => {
      wrote(sent(send), true);
      start();
    },
    write: (send) => {
      wrote(sent(send), false);
    },
    start,
    step: (send) => {
      wrote(sent(send), true);
      runningTurn();
    },
    end: () => {
      stepEnd();
      t.setState(session, 'idle');
    },
    stepEnd,
    deliver: (held) => {
      wrote(held, true);
      start();
    },
    deliverRunning: (held) => {
      wrote(held, true);
      runningTurn();
    },
  };
};
