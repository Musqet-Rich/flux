import type { FluxEvent, KnownEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

// The daemon's session waits (ADR 0046 § 1; `flux send --wait` and the kept `/compact`s): a sink on the daemon's event fan-out
// (create-daemon.ts) that hands each logged event to the waits on its session, so a wait costs
// nothing while nothing happens and wakes the moment something does. Two things log no event and
// are said here instead: an archive (session-lifecycle.ts), and the supervisor letting go of writes
// no turn took (supervisor-turns.ts). While an archive runs, the session's events still reach its
// waits but marked `quiet`, so a report is noted and nothing is looked at: the agent's close does
// not end a wait as a plain idle. The archive's end says `archived` once it has succeeded or,
// refused, `settled`, for one look at the session as it then is. Archives may overlap, so they are
// counted, and the session is quiet until the last has ended.

// Called with each known event logged for the watched session, `archived` once it is archived, and
// `settled` when its supervisor let go of writes still waiting for a turn. `quiet` while an archive
// runs: note the event, look at nothing yet.
export type Wake = (event: KnownEvent | 'archived' | 'settled', quiet: boolean) => void;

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
const safely = (wake: Wake, event: Parameters<Wake>[0], quiet: boolean): void => {
  try {
    wake(event, quiet);
  } catch (error) {
    console.error(`flux daemon: a session wait failed: ${String(error)}`);
  }
};

export const createSessionWaits = (): SessionWaits => {
  const watching = new Map<string, Set<Wake>>();
  const archiving = new Map<string, number>();
  const quiet = (session: string): boolean => (archiving.get(session) ?? 0) > 0;
  const tell = (session: string, event: Parameters<Wake>[0]): void => {
    const hushed = quiet(session);
    // A wake that stops its own watch deletes from the set being walked, which a Set allows.
    for (const wake of watching.get(session) ?? []) safely(wake, event, hushed);
  };
  // One archive fewer under way.
  const ended = (session: string): void => {
    const left = (archiving.get(session) ?? 1) - 1;
    if (left > 0) archiving.set(session, left);
    else archiving.delete(session);
  };
  return {
    observe: (event) => {
      if (fluxEvent.isKnown(event)) tell(event.session, event);
    },
    archiving: (session) => {
      archiving.set(session, (archiving.get(session) ?? 0) + 1);
    },
    // The row is archived, so the waits may say so whatever other archive is still running.
    archived: (session) => {
      ended(session);
      for (const wake of watching.get(session) ?? []) safely(wake, 'archived', false);
    },
    archiveFailed: (session) => {
      ended(session);
      tell(session, 'settled');
    },
    settled: (session) => {
      tell(session, 'settled');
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
