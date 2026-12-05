import type { FluxEvent, SessionState } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { StoppedSession, StoppedTask } from '../self-update-marker.ts';
import { openTasks } from '../routing/open-tasks.ts';

// What a graceful self-update (ADR 0048) reads of each session, fed every logged event: its state
// and the tasks its current process has open, each with what the agent called it. Held in memory,
// so after a restart only what the new process starts counts, as for the router's open tasks.
//
// A session is busy while a turn runs, or while it has a background task open that still counts
// under ADR 0042 § 19's rule (open-tasks.ts: not once it has been otherwise idle for 30 minutes, so
// a dev server never holds an update back for longer). Every task still open is listed as stopped,
// foreground or background, lapsed or not.

export interface SessionActivity {
  observe: (event: FluxEvent) => void;
  // The session's process exited: its tasks went with it.
  exited: (session: string) => void;
  busy: () => string[];
  state: (session: string) => SessionState;
  // Each session the restart would stop now: running, asking, or with a task open; and each of
  // `warned` (ADR 0048) not among them, with nothing open.
  stopping: (warned?: readonly string[]) => StoppedSession[];
  // Called after every change this reads; returns the unsubscribe.
  onChange: (listener: () => void) => () => void;
}

interface Session {
  state: SessionState;
  tasks: Map<string, StoppedTask>;
}

type Sessions = Map<string, Session>;

const of = (sessions: Sessions, session: string): Session => {
  const found = sessions.get(session) ?? { state: 'idle', tasks: new Map<string, StoppedTask>() };
  sessions.set(session, found);
  return found;
};

// Reads one event; true when it changed what this holds.
const read = (sessions: Sessions, event: FluxEvent): boolean => {
  if (!fluxEvent.isKnown(event) || event.parent !== undefined) return false;
  if (event.type === 'task.started') {
    const { taskId, description, agentType } = event.payload;
    const type = agentType === undefined ? {} : { agentType };
    of(sessions, event.session).tasks.set(taskId, { description, ...type });
    return true;
  }
  if (event.type === 'task.ended') {
    return of(sessions, event.session).tasks.delete(event.payload.taskId);
  }
  if (event.type !== 'session.state') return false;
  const s = of(sessions, event.session);
  s.state = event.payload.state;
  if (s.state === 'ended') s.tasks.clear();
  return true;
};

const stopping = (sessions: Sessions, warned: readonly string[]): StoppedSession[] => {
  const open = [...sessions]
    .filter(([, s]) => s.state === 'running' || s.state === 'waiting_user' || s.tasks.size > 0)
    .map(([session, s]) => ({
      session,
      tasks: [...s.tasks.values()],
      asking: s.state === 'waiting_user',
    }));
  const named = new Set(open.map((s) => s.session));
  const rest = warned.filter((session) => !named.has(session));
  return [...open, ...rest.map((session) => ({ session, tasks: [], asking: false }))];
};

export const sessionActivity = (now: () => number = Date.now): SessionActivity => {
  const counted = openTasks();
  const sessions: Sessions = new Map();
  const listeners = new Set<() => void>();
  const changed = (): void => {
    for (const listener of listeners) listener();
  };
  return {
    observe: (event) => {
      if (fluxEvent.isKnown(event) && event.parent === undefined) counted.observe(event, now());
      if (read(sessions, event)) changed();
    },
    exited: (session) => {
      counted.forget(session);
      sessions.get(session)?.tasks.clear();
      changed();
    },
    busy: () =>
      [...sessions]
        .filter(([session, s]) => s.state === 'running' || counted.counts(session, now()))
        .map(([session]) => session),
    state: (session) => sessions.get(session)?.state ?? 'idle',
    stopping: (warned = []) => stopping(sessions, warned),
    onChange: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};
