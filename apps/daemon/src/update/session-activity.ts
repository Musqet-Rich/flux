import type { FluxEvent, SessionState } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { StoppedSession, StoppedTask } from '../self-update-marker.ts';
import { updateTexts } from './update-texts.ts';

// What a graceful self-update (ADR 0048) reads of each session, fed every logged event and every
// agent exit: its state, whether its agent process is alive, and the tasks that process has open,
// each with what the agent called it. Held in memory, so after a restart only what the new
// process starts counts, as for the router's open tasks (routing/open-tasks.ts).
//
// A session is busy while a turn runs, or while it has a background task open that still counts
// under ADR 0042 § 19's rule: not once the session has been otherwise idle for 30 minutes. A
// drain `hold`s a session as it warns it: its lapse is held where it stands, so the warning's own
// turn does not restart that clock, and it stays busy until the warning is logged and no turn has
// it still to take (`pending`, the supervisor's unconsumed writes), so the turn the warning starts
// is waited for too; `release` lets go of every hold when the drain ends.

export interface SessionActivity {
  observe: (event: FluxEvent) => void;
  // The session's process exited, its tasks with it; `caused` by a close or an interrupt.
  exited: (session: string, caused: boolean) => void;
  busy: () => string[];
  state: (session: string) => SessionState;
  hold: (session: string) => void;
  release: () => void;
  // Each session whose agent process is alive now, with every task it has open, foreground or
  // background, lapsed or not.
  stopping: () => StoppedSession[];
  // Called after every change this reads; returns the unsubscribe.
  onChange: (listener: () => void) => () => void;
}

const lapseMs = 30 * 60_000;

interface Open extends StoppedTask {
  background: boolean;
}

interface Session {
  state: SessionState;
  alive: boolean;
  tasks: Map<string, Open>;
  // Since when it has been idle (no turn, no ask); null while it is not.
  idleSince: number | null;
  // The lapse a drain held before warning it.
  held: number | null;
  // Warned: `sent` until the warning is logged, then `logged`.
  warned: 'sent' | 'logged' | null;
}

type Sessions = Map<string, Session>;

const of = (sessions: Sessions, session: string): Session => {
  const found = sessions.get(session) ?? {
    state: 'idle',
    alive: false,
    tasks: new Map<string, Open>(),
    idleSince: null,
    held: null,
    warned: null,
  };
  sessions.set(session, found);
  return found;
};

const gone = (s: Session): void => {
  s.alive = false;
  s.tasks.clear();
  s.held = null;
  s.warned = null;
};

const onState = (s: Session, state: SessionState, now: number): void => {
  s.state = state;
  if (state === 'running' || state === 'waiting_user') {
    s.alive = true;
    s.idleSince = null;
    return;
  }
  s.idleSince ??= now;
  if (state === 'ended') gone(s);
};

// Reads one event; true when it changed what this holds.
const read = (sessions: Sessions, event: FluxEvent, now: number): boolean => {
  if (!fluxEvent.isKnown(event) || event.parent !== undefined) return false;
  if (event.type === 'task.started') {
    const { taskId, description, agentType, background } = event.payload;
    const type = agentType === undefined ? {} : { agentType };
    of(sessions, event.session).tasks.set(taskId, { description, background, ...type });
    return true;
  }
  if (event.type === 'task.ended') {
    return of(sessions, event.session).tasks.delete(event.payload.taskId);
  }
  if (event.type === 'msg.user') {
    const s = sessions.get(event.session);
    if (s?.warned !== 'sent' || !updateTexts.isOwn(event.payload.text)) return false;
    s.warned = 'logged';
    return true;
  }
  if (event.type !== 'session.state') return false;
  onState(of(sessions, event.session), event.payload.state, now);
  return true;
};

const lapse = (s: Session): number =>
  s.held ?? (s.idleSince === null ? Infinity : s.idleSince + lapseMs);

// A turn that runs is busy whatever it is doing, a long tool call (a `flux_pr_wait`) included.
const isBusy = (s: Session, now: number, pending: boolean): boolean =>
  s.state === 'running' ||
  s.warned === 'sent' ||
  (s.warned === 'logged' && pending) ||
  ([...s.tasks.values()].some((t) => t.background) && now < lapse(s));

const stopped = (session: string, s: Session): StoppedSession => ({
  session,
  tasks: [...s.tasks.values()].map(({ description, agentType }) =>
    agentType === undefined ? { description } : { description, agentType },
  ),
  asking: s.state === 'waiting_user',
  idle: s.state === 'idle' && s.tasks.size === 0,
  running: s.state === 'running',
});

// A close or an interrupt leaves no process, whatever state is logged next. A crash nobody caused
// may be carried past by a nudge sequence (ADR 0042 § 20), which keeps the session running and
// spawns a new process with no state logged; when it is not, the session is logged `ended`, which
// takes the rest. So only its tasks go then.
const exited = (s: Session | undefined, caused: boolean, now: number): void => {
  if (s !== undefined && caused) {
    onState(s, s.state === 'ended' ? 'ended' : 'idle', now);
    gone(s);
  }
  s?.tasks.clear();
};

// `pending`: whether a write sent to the session waits for a turn to take it.
export const sessionActivity = (
  now: () => number = Date.now,
  pending: (session: string) => boolean = () => false,
): SessionActivity => {
  const sessions: Sessions = new Map();
  const listeners = new Set<() => void>();
  const changed = (): void => {
    for (const listener of listeners) listener();
  };
  return {
    observe: (event) => {
      if (read(sessions, event, now())) changed();
    },
    exited: (session, caused) => {
      exited(sessions.get(session), caused, now());
      changed();
    },
    busy: () =>
      [...sessions]
        .filter(([session, s]) => isBusy(s, now(), s.warned === 'logged' && pending(session)))
        .map(([session]) => session),
    state: (session) => sessions.get(session)?.state ?? 'idle',
    hold: (session) => {
      const s = of(sessions, session);
      s.warned = 'sent';
      if (s.idleSince !== null) s.held ??= s.idleSince + lapseMs;
    },
    release: () => {
      for (const s of sessions.values()) {
        s.held = null;
        s.warned = null;
      }
    },
    stopping: () =>
      [...sessions].filter(([, s]) => s.alive).map(([session, s]) => stopped(session, s)),
    onChange: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};
