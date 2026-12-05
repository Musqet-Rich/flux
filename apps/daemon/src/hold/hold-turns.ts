import type { KnownEvent } from '@flux/protocol';

// What the log says of each session's turns, for the operator hold (ADR 0042 § 5, create-holds.ts):
// the open turn's provenance (the managers an interrupt stops), and whether the operator's write a
// send's hold waits on has been taken. A turn takes it when it starts after the write and is not
// exactly `{self}`: the turn whose `turn.started.writes` lists it, or the batch a nudge sequence
// held it for (whose `writes` don't list held writes), never a turn already running when it was
// sent nor the sequence's own notes and compact turns.

export interface HoldTurns {
  // `ended`: the turn that took the awaited write ended; `exited`: the process is gone.
  observe: (event: KnownEvent) => 'ended' | 'exited' | null;
  // The operator's write at `seq` is awaited; taken already by an open turn started after it.
  await: (session: string, seq: number) => void;
  taken: (session: string) => boolean;
  settled: (session: string) => void;
  // The managers the open turn's provenance names.
  managers: (session: string) => string[];
}

interface Turn {
  open: boolean;
  provenance: readonly string[];
  seq: number;
}

const takes = (t: Turn, seq: number): boolean =>
  t.seq > seq && !(t.provenance.length === 1 && t.provenance[0] === 'self');

export const holdTurns = (): HoldTurns => {
  const turns = new Map<string, Turn>();
  const writes = new Map<string, { seq: number; taken: boolean }>();
  const started = (session: string, turn: Turn): void => {
    turns.set(session, turn);
    const w = writes.get(session);
    if (w !== undefined && takes(turn, w.seq)) w.taken = true;
  };
  return {
    observe: (event) => {
      const { session } = event;
      if (event.type === 'turn.started') {
        started(session, {
          open: true,
          provenance: event.payload.provenance ?? [],
          seq: event.seq,
        });
        return null;
      }
      if (event.type === 'session.state' && event.payload.state === 'ended') {
        turns.delete(session);
        return 'exited';
      }
      const t = turns.get(session);
      if (event.type !== 'turn.ended' || t?.open !== true) return null;
      turns.set(session, { ...t, open: false });
      return writes.get(session)?.taken === true ? 'ended' : null;
    },
    await: (session, seq) => {
      const t = turns.get(session);
      writes.set(session, { seq, taken: t?.open === true && takes(t, seq) });
    },
    taken: (session) => writes.get(session)?.taken === true,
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
