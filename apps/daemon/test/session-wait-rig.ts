import type { FluxEvent, SessionState } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import { createAskRegistry } from '../src/create-ask-registry.ts';
import type { ControlHandlerOptions } from '../src/create-control-handler.ts';
import { createControlHandler } from '../src/create-control-handler.ts';
import type { SessionRecord } from '../src/create-session-store.ts';
import type { SessionSupervisor } from '../src/create-session-supervisor.ts';
import type { WriteRef } from '../src/supervisor-types.ts';
import { createSessionWaits } from '../src/manager/create-session-waits.ts';
import type { WaitAnswer } from '../src/manager/wait-target.ts';
import { waitTarget } from '../src/manager/wait-target.ts';
import { sessionWaitParts } from './session-wait-parts.ts';

// The daemon's session wait (manager/wait-target.ts, behind `flux send --wait`), over real stores (the log,
// the session store, the ask registry, the held store, the last reports) and the real waits
// registry on the rig's own event fan-out. Only the supervisor is a stand-in: a test says which
// writes wait for a turn (`queued`, its `inFlight()`), and its send starts a turn as the real
// one's does, setting the session running before it returns. `mgr` is a manager that opened `kid`.

const unused = (): Promise<never> => Promise.reject(new Error('unused'));

export type WaitUntil = 'idle' | 'question' | 'done' | 'blocked';

// A wait in flight: `answer` resolves with the daemon's answer; `settled` says whether it has.
export interface Waiting {
  answer: Promise<WaitAnswer>;
  settled: () => boolean;
}

const fakeSupervisor =
  (queued: Map<string, WriteRef[]>, state: (session: string, next: SessionState) => void) =>
  (record: SessionRecord): SessionSupervisor => ({
    send: () => {
      state(record.session, 'running');
      return Promise.resolve(1);
    },
    waiting: (on) => {
      state(record.session, on ? 'waiting_user' : 'running');
    },
    interrupt: () => {},
    interrupted: () => false,
    close: () => Promise.resolve(),
    kill: () => {},
    state: () => 'idle',
    holds: () => false,
    holdsOperator: () => false,
    refusal: () => null,
    compact: () => Promise.resolve(),
    resume: () => Promise.resolve(),
    provenance: () => [],
    unconsumed: () => queued.has(record.session),
    compacting: () => false,
    inFlight: () => ({ turn: [], queued: queued.get(record.session) ?? [] }),
    managerCompact: () => Promise.resolve(0),
  });

// The rig's fan-out: every event to the last reports, then to the waits, as create-daemon.ts.
const setup = () => {
  const s = sessionWaitParts.stores();
  const waits = createSessionWaits();
  const asks = createAskRegistry();
  const queued = new Map<string, WriteRef[]>();
  const emitted: FluxEvent[] = [];
  const watching = { count: 0 };
  const emit = (event: FluxEvent): void => {
    emitted.push(event);
    if (fluxEvent.isKnown(event)) s.lastReports.fold(event);
    waits.observe(event);
  };
  const state = (session: string, next: SessionState): void => {
    s.sessions.setState(session, next);
    emit(s.log.append(session, { type: 'session.state', payload: { state: next } }));
  };
  const watch: typeof waits.watch = (session, wake) => {
    watching.count += 1;
    const stop = waits.watch(session, wake);
    return () => {
      watching.count -= 1;
      stop();
    };
  };
  const options: ControlHandlerOptions = {
    ...s,
    asks,
    waits: { watch },
    attachments: { offer: unused, remove: () => Promise.resolve(), markSent: () => {} },
    supervisor: fakeSupervisor(queued, state),
    emit,
    pairingUrl: () => 'u',
    revokeDevice: () => Promise.resolve(),
    openSession: unused,
    // In the archive op's order (session-lifecycle.ts): muted, archived, then told.
    archiveSession: (session: string) => {
      waits.archiving(session);
      s.sessions.setArchived(session, true);
      waits.archived(session);
      return Promise.resolve();
    },
    clearSession: () => Promise.resolve({ seq: 1 }),
    renameSession: () => {
      throw new Error('unused');
    },
    getAgents: () => [],
  };
  const handle = createControlHandler(options);
  return { ...s, asks, waits, queued, emitted, watching, emit, state, handle, options };
};

type Rig = ReturnType<typeof setup>;

const track = (answer: Promise<WaitAnswer>): Waiting => {
  let done = false;
  const mark = (): void => {
    done = true;
  };
  // Both ways, so a refused wait leaves no second, unhandled rejection behind.
  void answer.then(mark).catch(mark);
  return { answer, settled: () => done };
};

// `kid` waited on, as `flux send --wait` waits (script-wait.ts).
const wait = (
  rig: Rig,
  until: WaitUntil,
  extra: { timeoutMs?: number; signal?: AbortSignal } = {},
): Waiting => {
  const { signal, ...rest } = extra;
  const kid = rig.options.sessions.get('kid');
  return track(waitTarget(rig.options, { target: 'kid', until, ...rest }, kid, signal));
};

// The session's agent reports, as flux_notify does.
const notify = async (rig: Rig, level: 'info' | 'done' | 'blocked', summary: string) => {
  await rig.handle({ type: 'notify', session: 'kid', level, summary });
};

// Lets every queued microtask and I/O callback run, so a woken wait has looked.
const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

// The rig's handler behind a real control socket, for a real client to call and give up on.
const socket = (rig: Rig) => sessionWaitParts.socket(rig.handle);

export const sessionWaitRig = { setup, wait, notify, settle, socket };
