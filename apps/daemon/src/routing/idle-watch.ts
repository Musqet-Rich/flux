import type { KnownEvent } from '@flux/protocol';

import type { TreeIndex } from '../tree/tree-index.ts';
import type { InboxStore } from './create-inbox-store.ts';
import type { IdleCheck, IdleSink } from './idle-lane.ts';
import type { OpenTasks } from './open-tasks.ts';
import type { Drafts } from './route-drafts.ts';
import { routePlan } from './route-plan.ts';
import type { QuietProbe } from './subtree-quiet.ts';
import { subtreeQuiet } from './subtree-quiet.ts';

// § 22's idle lane after the turn (ADR 0042, R4): a routed captain whose turn ended active only
// by a hold or an open task raises `idle` as an entry of its own once it goes quiet, routed like
// an `ancestor` outcome to its nearest live ancestor, digest when every send in that turn was
// `batch`. Once per quiet spell: a turn that is not `{self}` (§ 20's nudge and compaction turns
// aren't new work) or an ask drops what is pending (a process end an interrupt or a close caused
// raises it at once as digest, § 19), and the next turn's end decides afresh. New work also takes
// back what the inbox still holds about it: its queued late `idle` entries are dropped and its
// queued entries lose the flag.
//
// It goes quiet when its open tasks stop counting (open-tasks.ts, 30 minutes idle; a timer, which
// takes them as lapsed whatever the clock reads), a hold ends (`recheck`, § 5) or its process
// exits by itself (`exited`), leaving no task of its own. A task that ends doesn't recheck: on
// Claude its end starts a turn by itself (fixtures/claude/background-task.jsonl), whose own end
// carries the flag (§ 19).
//
// What waits is kept in the routing marks (`idle_pending`), so a daemon start releases it
// (`resume`, §§ 12, 19's deferred `stopped`): the process is gone, its tasks with it, so a
// session now quiet raises its `idle` at once, saying the process ended with a task open. The
// daemon's own stop (`stopping`) closes every agent, which drops nothing it has kept.

export interface Timer {
  cancel: () => void;
}

export interface IdleWatchOptions {
  tree: () => TreeIndex;
  inbox: Pick<InboxStore, 'unidle'>;
  probe: QuietProbe;
  // A write is waiting that no turn has taken yet: it will run again.
  unconsumed: (session: string) => boolean;
  tasks: OpenTasks;
  write: (child: string, drafts: Drafts) => void;
  now: () => number;
  schedule: (run: () => void, ms: number) => Timer;
  // The session waits on a PR (ADR 0058 § 5): its late `idle` is digest.
  waiting: (session: string) => boolean;
  marks: {
    idlePending: (session: string) => 'each' | 'batch' | null;
    setIdlePending: (session: string, pending: 'each' | 'batch' | null) => void;
    idleSessions: () => string[];
  };
}

export interface IdleWatch extends IdleSink {
  observe: (event: KnownEvent) => void;
  // Something that kept the session active (a hold) has ended: raise its `idle` if now quiet.
  recheck: (session: string) => void;
  // Its process exited (its tasks already forgotten); `caused` by an interrupt or a close.
  exited: (session: string, caused: boolean) => void;
  // A manager is about to close or `/clear` the session (§ 19): if it is the session's nearest
  // live manager, the close that follows writes no late `idle` into that manager's own inbox.
  // Null once the close has finished, whether or not a process ended, so the mark never outlives
  // the close: an interrupt by the operator after it still writes the late `idle`.
  closing: (session: string, manager: string | null) => void;
  forget: (session: string) => void;
  // After a start: what waited before it is raised for each session now quiet.
  resume: () => void;
  // The daemon is stopping: the closes that follow keep what waits for the next start.
  stopping: () => void;
}

interface Pending {
  batch: boolean;
  timer: Timer | null;
  // Its process ended with the task open (a restart, an exit): the line it raises says so.
  ended?: boolean;
}

const isSelf = (event: KnownEvent): boolean =>
  event.type === 'turn.started' &&
  event.payload.provenance?.length === 1 &&
  event.payload.provenance[0] === 'self';

// `lapsed`: its open tasks no longer count, whatever the clock reads.
const quietNow = (o: IdleWatchOptions, session: string, lapsed: boolean): boolean => {
  const s = o.tree().get(session);
  const probe = lapsed ? { ...o.probe, tasks: (): boolean => false } : o.probe;
  return s !== undefined && !subtreeQuiet.active(s, probe) && !o.unconsumed(session);
};

const flushOf = (batch: boolean): { digest?: 'batch' } => (batch ? { digest: 'batch' } : {});

const restartText = 'idle: the process ended with a background task open';

// `waking` false: the operator's own action ended the process (§ 19), so it is digest.
const writeIdle = (o: IdleWatchOptions, session: string, p: Pending, waking = true): void => {
  const manager = routePlan.nearestLive(o.tree(), session);
  if (manager === null) return;
  const { batch } = p;
  const text = p.ended === true ? restartText : '';
  // A batch child's digest `idle` flushes with its batch (§ 6, digest-flush.ts). One subscribed to
  // a PR is idle by choice, so its `idle` is digest too (ADR 0063 § 7).
  const woken = waking && !batch && !o.waiting(session);
  const draft = { manager, kind: 'idle', waking: woken, text, ...flushOf(batch) };
  o.write(session, { copies: [draft], notes: [] });
};

interface Moves {
  // A turn that is not `{self}` starts: what waits goes, its `batch` carried to that turn's end.
  start: (session: string) => void;
  drop: (session: string) => void;
  arm: (session: string) => void;
  raise: (session: string, lapsed: boolean) => void;
  // A close or interrupt ended the process: kept through the daemon's stop, else released as
  // digest.
  closed: (session: string) => void;
}

// New work (a turn that is not `{self}`) takes back what waits; idle arms; an ask drops it; a
// process gone (an exit `exited` didn't already settle, e.g. a crash in a `{self}` turn) raises it.
const onEvent = (o: IdleWatchOptions, m: Moves, event: KnownEvent): void => {
  if (event.parent !== undefined) return;
  if (event.type === 'turn.started' && !isSelf(event)) {
    m.start(event.session);
    o.inbox.unidle(event.session);
  }
  if (event.type !== 'session.state') return;
  const { state } = event.payload;
  if (state === 'idle') m.arm(event.session);
  if (state === 'ended') m.raise(event.session, true);
  if (state === 'waiting_user') m.drop(event.session);
};

interface Keep {
  on: boolean;
  // The manager closing each session, until its close lands (`closing`).
  closers: Map<string, string>;
}

// Every caused exit counts as the operator's own action (digest, § 19): the only daemon-wide
// close is the daemon's stop, which `keep.on` covers. A manager's own close or `/clear` of the
// session makes no entry for that manager (§ 19's `write.dropped` rule).
const closeMove =
  (
    o: IdleWatchOptions,
    pending: Map<string, Pending>,
    keep: Keep,
    drop: (session: string, kept?: boolean) => void,
  ) =>
  (session: string): void => {
    const p = pending.get(session);
    const by = keep.closers.get(session);
    keep.closers.delete(session);
    drop(session, keep.on);
    if (p === undefined || keep.on) return;
    if (by !== undefined && by === routePlan.nearestLive(o.tree(), session)) return;
    writeIdle(o, session, { ...p, ended: true }, false);
  };

// What waits per session, and the moves on it.
const movesOf = (o: IdleWatchOptions, pending: Map<string, Pending>, keep: Keep): Moves => {
  // `kept`: the daemon's stop closes it, so the mark stays for the next start.
  const drop = (session: string, kept = false): void => {
    pending.get(session)?.timer?.cancel();
    if (pending.delete(session) && !kept) o.marks.setIdlePending(session, null);
  };
  const raise = (session: string, lapsed: boolean): void => {
    const p = pending.get(session);
    if (p === undefined || !quietNow(o, session, lapsed)) return;
    drop(session);
    writeIdle(o, session, p);
  };
  const closed = closeMove(o, pending, keep, drop);
  // Idle now: raise when its open tasks stop counting, or now if none is open any more (one ended
  // inside a `{self}` turn, or with a process a nudge sequence carried on past).
  const arm = (session: string): void => {
    const p = pending.get(session);
    const at = o.tasks.lapsesAt(session);
    if (p === undefined || at === null) {
      raise(session, false);
      return;
    }
    p.timer?.cancel();
    p.timer = o.schedule(() => {
      p.timer = null;
      raise(session, true);
    }, at - o.now());
  };
  return {
    start: (session) => {
      drop(session);
    },
    drop: (session) => {
      drop(session);
    },
    arm,
    raise,
    closed,
  };
};

// The daemon's stop and start (§ 12): a close's (or an archive's) forgetting keeps the mark
// through the stop, and the start raises what was kept, saying the process ended.
const restarts = (
  o: IdleWatchOptions,
  w: { pending: Map<string, Pending>; carried: Map<string, boolean>; keep: Keep; m: Moves },
): Pick<IdleWatch, 'forget' | 'stopping' | 'resume'> => ({
  forget: (session) => {
    w.keep.closers.delete(session);
    const p = w.pending.get(session);
    p?.timer?.cancel();
    w.pending.delete(session);
    w.carried.delete(session);
    if (p !== undefined && !w.keep.on) o.marks.setIdlePending(session, null);
  },
  stopping: () => {
    w.keep.on = true;
  },
  resume: () => {
    w.keep.on = false;
    for (const session of o.marks.idleSessions()) {
      const batch = o.marks.idlePending(session) === 'batch';
      const p = w.pending.get(session) ?? { batch, timer: null };
      w.pending.set(session, { ...p, ended: true });
      w.m.raise(session, true);
    }
  },
});

export const idleWatch = (o: IdleWatchOptions): IdleWatch => {
  const pending = new Map<string, Pending>();
  const keep: Keep = { on: false, closers: new Map() };
  const m = movesOf(o, pending, keep);
  // The `batch` of an idle a turn's start dropped, for that turn's end (the turn a task's end
  // starts reports as its batch, R4).
  const carried = new Map<string, boolean>();
  const start = (session: string): void => {
    carried.set(session, pending.get(session)?.batch === true);
    m.drop(session);
  };
  return {
    ended: (session: string, check: IdleCheck | null) => {
      m.drop(session);
      carried.delete(session);
      if (check?.later !== true) {
        o.marks.setIdlePending(session, null);
        return;
      }
      pending.set(session, { batch: check.batch, timer: null });
      o.marks.setIdlePending(session, check.batch ? 'batch' : 'each');
    },
    pendingBatch: (session) =>
      pending.get(session)?.batch === true || carried.get(session) === true,
    observe: (event) => {
      onEvent(o, { ...m, start }, event);
    },
    recheck: (session) => {
      m.raise(session, false);
    },
    exited: (session, caused) => {
      if (caused) m.closed(session);
      else m.raise(session, true);
    },
    closing: (session, manager) => {
      if (manager === null) keep.closers.delete(session);
      else keep.closers.set(session, manager);
    },
    ...restarts(o, { pending, carried, keep, m }),
  };
};
