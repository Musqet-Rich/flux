import type { KnownEvent } from '@flux/protocol';

// The open background tasks § 4's quiet test counts (ADR 0042 §§ 4, 19), per session: a
// backgrounded `task.started` without its `task.ended` (a foreground Bash call or subagent is a
// task too, ended within its turn). Only the current process's count, so the set goes when
// the process does (`ended`): protocol § 6 never synthesises a task's end, and a killed process
// leaves its tasks open in the log for ever. Held in memory and fed only live events, so after a
// daemon restart only tasks the new process starts count. A task stops counting once the session
// has been otherwise idle for 30 minutes (§ 19: a dev server or a `tail -f` never ends).
//
// A Stop hook's `background_tasks` lists only tasks still running: one that ended during the turn
// is gone from it (fixtures/claude/stop-hook-tasks.hook-input.jsonl). The report gate no longer
// reads it (ADR 0055).

export interface OpenTasks {
  observe: (event: KnownEvent, now: number) => void;
  // The session has a task open that still counts at `now`.
  counts: (session: string, now: number) => boolean;
  // When its open tasks stop counting; null when none is open or it is not idle.
  lapsesAt: (session: string) => number | null;
  forget: (session: string) => void;
}

const lapseMs = 30 * 60_000;

interface Open {
  ids: Set<string>;
  // Since when the session has been idle (no turn running, no ask open); null while it is not.
  idleSince: number | null;
}

const onState = (open: Open, state: string, now: number): void => {
  if (state === 'ended') open.ids.clear();
  if (state === 'idle' || state === 'ended') open.idleSince ??= now;
  else open.idleSince = null;
};

export const openTasks = (): OpenTasks => {
  const sessions = new Map<string, Open>();
  const of = (session: string): Open => {
    const found = sessions.get(session) ?? { ids: new Set<string>(), idleSince: null };
    sessions.set(session, found);
    return found;
  };
  const lapsesAt = (session: string): number | null => {
    const open = sessions.get(session);
    if (open === undefined || open.ids.size === 0 || open.idleSince === null) return null;
    return open.idleSince + lapseMs;
  };
  return {
    observe: (event, now) => {
      if (event.type === 'task.started' && event.payload.background) {
        of(event.session).ids.add(event.payload.taskId);
      }
      if (event.type === 'task.ended') of(event.session).ids.delete(event.payload.taskId);
      if (event.type === 'session.state' && event.parent === undefined) {
        onState(of(event.session), event.payload.state, now);
      }
    },
    counts: (session, now) => {
      const open = sessions.get(session);
      if (open === undefined || open.ids.size === 0) return false;
      return now < (lapsesAt(session) ?? Infinity);
    },
    lapsesAt,
    forget: (session) => {
      sessions.delete(session);
    },
  };
};
