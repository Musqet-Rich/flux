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
// aren't new work), an ask or a process end someone caused drops what is pending, and the next
// turn's end decides afresh. New work also takes back what the inbox still holds about it: its
// queued late `idle` entries are dropped and its queued entries lose the flag.
//
// It goes quiet when its open tasks stop counting (open-tasks.ts, 30 minutes idle; a timer, which
// takes them as lapsed whatever the clock reads), a hold ends (`recheck`, S2-14's) or its process
// exits by itself (`exited`), leaving no task of its own. A task that ends doesn't recheck: on
// Claude its end starts a turn by itself (fixtures/claude/background-task.jsonl), whose own end
// carries the flag (§ 19).

export interface Timer {
  cancel: () => void;
}

export interface IdleWatchOptions {
  tree: () => TreeIndex;
  inbox: Pick<InboxStore, 'unidle'>;
  probe: QuietProbe;
  tasks: OpenTasks;
  write: (child: string, drafts: Drafts) => void;
  now: () => number;
  schedule: (run: () => void, ms: number) => Timer;
}

export interface IdleWatch extends IdleSink {
  observe: (event: KnownEvent) => void;
  // Something that kept the session active (a hold) has ended: raise its `idle` if now quiet.
  recheck: (session: string) => void;
  // Its process exited (its tasks already forgotten); `caused` by an interrupt or a close.
  exited: (session: string, caused: boolean) => void;
  forget: (session: string) => void;
}

interface Pending {
  batch: boolean;
  timer: Timer | null;
}

const isSelf = (event: KnownEvent): boolean =>
  event.type === 'turn.started' &&
  event.payload.provenance?.length === 1 &&
  event.payload.provenance[0] === 'self';

// `lapsed`: its open tasks no longer count, whatever the clock reads.
const quietNow = (o: IdleWatchOptions, session: string, lapsed: boolean): boolean => {
  const s = o.tree().get(session);
  const probe = lapsed ? { ...o.probe, tasks: (): boolean => false } : o.probe;
  return s !== undefined && !subtreeQuiet.active(s, probe);
};

const writeIdle = (o: IdleWatchOptions, session: string, batch: boolean): void => {
  const manager = routePlan.nearestLive(o.tree(), session);
  if (manager === null) return;
  const draft = { manager, kind: 'idle', waking: !batch, text: '' };
  o.write(session, { copies: [draft], notes: [] });
};

export const idleWatch = (o: IdleWatchOptions): IdleWatch => {
  const pending = new Map<string, Pending>();
  const drop = (session: string): void => {
    pending.get(session)?.timer?.cancel();
    pending.delete(session);
  };
  const raise = (session: string, lapsed: boolean): void => {
    const p = pending.get(session);
    if (p === undefined || !quietNow(o, session, lapsed)) return;
    drop(session);
    writeIdle(o, session, p.batch);
  };
  // Idle now: raise when its open tasks stop counting.
  const arm = (session: string): void => {
    const p = pending.get(session);
    const at = o.tasks.lapsesAt(session);
    if (p === undefined || at === null) return;
    p.timer?.cancel();
    p.timer = o.schedule(() => {
      p.timer = null;
      raise(session, true);
    }, at - o.now());
  };
  return {
    ended: (session: string, check: IdleCheck | null) => {
      drop(session);
      if (check?.later === true) pending.set(session, { batch: check.batch, timer: null });
    },
    observe: (event) => {
      if (event.parent !== undefined) return;
      if (event.type === 'turn.started' && !isSelf(event)) {
        drop(event.session);
        o.inbox.unidle(event.session);
      }
      if (event.type !== 'session.state') return;
      if (event.payload.state === 'idle') arm(event.session);
      if (event.payload.state === 'waiting_user') drop(event.session);
    },
    recheck: (session) => {
      raise(session, false);
    },
    exited: (session, caused) => {
      if (caused) drop(session);
      else raise(session, true);
    },
    forget: drop,
  };
};
