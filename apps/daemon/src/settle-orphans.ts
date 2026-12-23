import type { Told } from './delivery/restart-entries.ts';
import type { EventLog } from './create-event-log.ts';
import type { SessionStore } from './create-session-store.ts';
import { settleAsks } from './settle-asks.ts';
import type { SelfUpdate, StoppedSession } from './self-update-marker.ts';
import { selfUpdateMarker } from './self-update-marker.ts';
import type { HeldAtStart } from './settle-held-writes.ts';
import { settleHeldWrites } from './settle-held-writes.ts';

// What a daemon does on start with what the last one left behind (ADR 0017). An `ask` that
// never got its `ask.answered` has nobody waiting for the answer any more (the registry was in
// the dead process), so it is answered `aborted` and the card closes instead of erroring on
// tap. A session left `running` or `waiting_user` has no agent running: it is idle, and the
// next message resumes it. Only sessions in those two states can hold either kind of orphan,
// so only their logs are read.

export interface SettleOrphansOptions {
  log: EventLog;
  sessions: SessionStore;
  // The writes a nudge sequence held when the last daemon stopped (ADR 0042 § 20), settled after
  // the sessions are; absent where nothing can be pushed or resumed.
  heldWrites?: Omit<HeldAtStart, 'log' | 'sessions'>;
}

export interface Settled {
  asks: number;
  sessions: number;
  // Sessions a self-update left holding writes, for their supervisors to resume.
  resume?: string[];
  // The sessions caught mid-turn, and whether a self-update restarted the daemon (the marker,
  // read only where held writes are settled), for ADR 0042 § 12's restart (settle-restart.ts).
  interrupted?: string[];
  selfUpdate?: boolean;
  // What that self-update's marker said: the sessions it stopped, to be told after the start
  // (ADR 0048). Absent after any other start.
  updated?: SelfUpdate;
  // What the last clean stop stopped (self-update-marker.ts): its sessions are stored idle, since
  // closing an agent settles it, so `interrupted` never names them. Empty after a crash.
  stopped?: readonly StoppedSession[];
  // The children the start told a manager of (ADR 0042 § 12).
  told?: Told;
}

export const settleOrphans = ({ log, sessions, heldWrites }: SettleOrphansOptions): Settled => {
  const interrupted: string[] = [];
  const settled = { asks: 0, sessions: 0, interrupted };
  for (const summary of sessions.list()) {
    if (summary.state !== 'running' && summary.state !== 'waiting_user') continue;
    const { session } = summary;
    settled.asks += settleAsks(log, session);
    sessions.setState(session, 'idle');
    log.append(session, {
      type: 'session.state',
      payload: { state: 'idle', reason: 'daemon restarted' },
    });
    settled.sessions += 1;
    settled.interrupted.push(session);
  }
  if (heldWrites === undefined) return settled;
  const updated = selfUpdateMarker.consume(heldWrites.dataDir, heldWrites.now);
  const stop = selfUpdateMarker.consumeStop(heldWrites.dataDir);
  // The marker's own record first: a version that writes no `last-stop` may have run since the one
  // there was written.
  const stopped = updated?.sessions ?? stop;
  const selfUpdate = updated !== null;
  const resume = settleHeldWrites.settle({ ...heldWrites, log, sessions }, selfUpdate);
  return { ...settled, resume, selfUpdate, stopped, ...(updated === null ? {} : { updated }) };
};
