import type { FluxEvent, KnownEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

// The daemon side of `flux_session_wait` (ADR 0046 § 1): a sink on the daemon's event fan-out
// (create-daemon.ts) that hands each logged event to the waits on its session, so a wait costs
// nothing while nothing happens and wakes the moment something does. Two things log no event and
// are said here instead: an archive (session-lifecycle.ts), and the supervisor letting go of writes
// no turn took (supervisor-turns.ts). While an archive runs, nothing wakes the session's waits, so
// its close of the agent does not end one as a plain idle; the archive's end says `archived` once
// it has succeeded or, refused, `settled`, for one look at the session as it then is.

// Called with each known event logged for the watched session, `archived` once it is archived, and
// `settled` when its supervisor let go of writes still waiting for a turn.
export type Wake = (event: KnownEvent | 'archived' | 'settled') => void;

export interface SessionWaits {
  observe: (event: FluxEvent) => void;
  // An archive starting, succeeding (after the row is archived) or refused.
  archiving: (session: string) => void;
  archived: (session: string) => void;
  archiveFailed: (session: string) => void;
  settled: (session: string) => void;
  // Starts handing the session's events to `wake`; the returned function stops it.
  watch: (session: string, wake: Wake) => () => void;
}

// Never thrown into the event path: a fault loses one wake, not the event's other sinks.
const safely = (wake: Wake, event: Parameters<Wake>[0]): void => {
  try {
    wake(event);
  } catch (error) {
    console.error(`flux daemon: a session wait failed: ${String(error)}`);
  }
};

export const createSessionWaits = (): SessionWaits => {
  const watching = new Map<string, Set<Wake>>();
  const archiving = new Set<string>();
  const tell = (session: string, event: Parameters<Wake>[0]): void => {
    // A wake that stops its own watch deletes from the set being walked, which a Set allows.
    for (const wake of watching.get(session) ?? []) safely(wake, event);
  };
  return {
    observe: (event) => {
      if (fluxEvent.isKnown(event) && !archiving.has(event.session)) tell(event.session, event);
    },
    archiving: (session) => {
      archiving.add(session);
    },
    archived: (session) => {
      archiving.delete(session);
      tell(session, 'archived');
    },
    archiveFailed: (session) => {
      archiving.delete(session);
      tell(session, 'settled');
    },
    settled: (session) => {
      if (!archiving.has(session)) tell(session, 'settled');
    },
    watch: (session, wake) => {
      const set = watching.get(session) ?? new Set<Wake>();
      watching.set(session, set);
      set.add(wake);
      return () => {
        set.delete(wake);
        if (set.size === 0 && watching.get(session) === set) watching.delete(session);
      };
    },
  };
};
