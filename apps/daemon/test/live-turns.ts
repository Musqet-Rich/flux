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
}

export const liveTurns = (t: RouterHarness, session: string, folds = true): LiveTurns => {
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
  return {
    open: (send) => {
      turnProvenance.wrote(ctx, [send.from], true, false, [send(session)]);
      start();
    },
    write: (send) => {
      turnProvenance.wrote(ctx, [send.from], false, false, [send(session)]);
    },
    start,
    step: (send) => {
      turnProvenance.wrote(ctx, [send.from], true, false, [send(session)]);
      logStarted(turnProvenance.sent(ctx));
    },
    end: () => {
      stepEnd();
      t.setState(session, 'idle');
    },
    stepEnd,
  };
};
