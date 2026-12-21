import type { KnownEvent } from '@flux/protocol';

// What the log says of each session's turns, for the operator hold (ADR 0042 § 5, create-holds.ts):
// the open turn's provenance (the managers an interrupt stops), and where the operator's write a
// send's hold waits on stands. A turn takes it when its `turn.started.writes` lists it; one that
// lists no writes takes it when it starts after the write naming `operator`, as the batch a nudge
// sequence held it for does (held writes aren't listed). A `{self}` turn (the sequence's notes and
// compact turns, and a manager's `/compact`) never takes it, nor does a harness turn with no sender. A
// write sent while any turn runs rides on that turn: Claude may fold it in or run it as its own
// turn next (opencode always does), and the turn binder's settle window only starts at that
// turn's end. A later write sent into the same turn rides on it too, so a turn the operator
// started stays theirs. A process that exits before taking the write starts the window too,
// unless one runs already: the next process may run it, as after an interrupt the operator then
// writes past.

export interface HoldTurns {
  // `ended`: the turn that took the awaited write ended; `settle`: the turn it rode on ended, or
  // the process exited before taking it, so the settle window starts now (not again when one
  // runs); `exited`: the process is gone after taking it, or with no write awaited.
  observe: (event: KnownEvent) => 'ended' | 'settle' | 'exited' | null;
  // The operator's write at `seq` is awaited; true when the turn running now rides it or took it
  // already, false when the settle window starts at once.
  await: (session: string, seq: number, deferred: () => boolean) => boolean;
  taken: (session: string) => boolean;
  // Whether a nudge sequence holds the awaited write now (`supervisor.holds`), asked when the
  // settle window ends, since a sequence may catch a write only at the end of the turn it rode on.
  deferred: (session: string) => boolean;
  settled: (session: string) => void;
  // The managers the open turn's provenance names.
  managers: (session: string) => string[];
}

interface Turn {
  open: boolean;
  provenance: readonly string[];
  writes: readonly number[];
  seq: number;
}

interface Write {
  seq: number;
  taken: boolean;
  riding: boolean;
  deferred: () => boolean;
}

const self = (t: Turn): boolean => t.provenance.length === 1 && t.provenance[0] === 'self';

const takes = (t: Turn, seq: number): boolean =>
  !self(t) &&
  (t.writes.includes(seq) ||
    (t.writes.length === 0 && t.seq > seq && t.provenance.includes('operator')));

// The end of the open turn: what it means for the awaited write.
const ended = (w: Write | undefined): 'ended' | 'settle' | null => {
  if (w === undefined) return null;
  if (w.taken) return 'ended';
  if (!w.riding) return null;
  w.riding = false;
  return 'settle';
};

export const holdTurns = (): HoldTurns => {
  const turns = new Map<string, Turn>();
  const writes = new Map<string, Write>();
  const started = (session: string, turn: Turn): void => {
    turns.set(session, turn);
    const w = writes.get(session);
    if (w !== undefined && takes(turn, w.seq)) w.taken = true;
  };
  return {
    observe: (event) => {
      const { session } = event;
      if (event.type === 'turn.started') {
        const { provenance = [], writes: listed = [] } = event.payload;
        started(session, { open: true, provenance, writes: listed, seq: event.seq });
        return null;
      }
      if (event.type === 'session.state' && event.payload.state === 'ended') {
        turns.delete(session);
        const w = writes.get(session);
        if (w === undefined || w.taken) return 'exited';
        return ended(w);
      }
      const t = turns.get(session);
      if (event.type !== 'turn.ended' || t?.open !== true) return null;
      turns.set(session, { ...t, open: false });
      return ended(writes.get(session));
    },
    await: (session, seq, deferred) => {
      const t = turns.get(session);
      const taken = t?.open === true && takes(t, seq);
      const riding = t?.open === true && !taken;
      writes.set(session, { seq, taken, riding, deferred });
      return riding || taken;
    },
    taken: (session) => writes.get(session)?.taken === true,
    deferred: (session) => writes.get(session)?.deferred() === true,
    settled: (session) => {
      writes.delete(session);
    },
    managers: (session) => {
      const t = turns.get(session);
      const sources = t?.open === true ? t.provenance : [];
      return sources.filter((s) => s.startsWith('manager:')).map((s) => s.slice(8));
    },
  };
};
