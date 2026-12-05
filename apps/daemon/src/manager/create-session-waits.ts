import type { FluxEvent, KnownEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

// The daemon side of `flux_session_wait` (ADR 0046 § 1): a sink on the daemon's event fan-out
// (create-daemon.ts) that hands each logged event to the waits on its session, so a wait costs
// nothing while nothing happens and wakes the moment something does. An archive logs no event, so
// the archive op says so itself as it starts (session-lifecycle.ts), waking the waits with null.

// Called with each known event logged for the watched session, and with null as it is archived.
export type Wake = (event: KnownEvent | null) => void;

export interface SessionWaits {
  observe: (event: FluxEvent) => void;
  archived: (session: string) => void;
  // Starts handing the session's events to `wake`; the returned function stops it.
  watch: (session: string, wake: Wake) => () => void;
}

// Never thrown into the event path: a fault loses one wake, not the event's other sinks.
const safely = (wake: Wake, event: KnownEvent | null): void => {
  try {
    wake(event);
  } catch (error) {
    console.error(`flux daemon: a session wait failed: ${String(error)}`);
  }
};

export const createSessionWaits = (): SessionWaits => {
  const watching = new Map<string, Set<Wake>>();
  const tell = (session: string, event: KnownEvent | null): void => {
    // A wake that stops its own watch deletes from the set being walked, which a Set allows.
    for (const wake of watching.get(session) ?? []) safely(wake, event);
  };
  return {
    observe: (event) => {
      if (fluxEvent.isKnown(event)) tell(event.session, event);
    },
    archived: (session) => {
      tell(session, null);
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
