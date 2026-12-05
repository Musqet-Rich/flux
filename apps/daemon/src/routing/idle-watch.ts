import type { KnownEvent } from '@flux/protocol';

import type { TreeIndex } from '../tree/tree-index.ts';
import type { IdleCheck, IdleSink } from './idle-lane.ts';
import type { OpenTasks } from './open-tasks.ts';
import type { Drafts } from './route-drafts.ts';
import { routePlan } from './route-plan.ts';
import type { QuietProbe } from './subtree-quiet.ts';
import { subtreeQuiet } from './subtree-quiet.ts';

// § 22's idle lane after the turn (ADR 0042, R4): a routed captain whose turn ended active only
// by a hold or an open task raises `idle` as an entry of its own once it goes quiet, routed like
// an `ancestor` outcome to its nearest live ancestor, digest when every send in that turn was
// `batch`. Once per quiet spell: anything that makes the captain run again (a write, a turn, an
// ask) or ends its process drops what is pending, and the next turn's end decides afresh.
//
// It goes quiet when its open tasks stop counting (open-tasks.ts, 30 minutes idle; a timer) or a
// hold ends (`recheck`, S2-14's). A task that ends doesn't recheck: on Claude its end starts a
// turn by itself (fixtures/claude/background-task.jsonl), whose own end carries the flag (§ 19).

export interface Timer {
  cancel: () => void;
}

export interface IdleWatchOptions {
  tree: () => TreeIndex;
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
  forget: (session: string) => void;
}

interface Pending {
  batch: boolean;
  timer: Timer | null;
}

export const idleWatch = (o: IdleWatchOptions): IdleWatch => {
  const pending = new Map<string, Pending>();
  const drop = (session: string): void => {
    pending.get(session)?.timer?.cancel();
    pending.delete(session);
  };
  const raise = (session: string): void => {
    const p = pending.get(session);
    const tree = o.tree();
    const s = tree.get(session);
    if (p === undefined || s === undefined || subtreeQuiet.active(s, o.probe)) return;
    drop(session);
    const manager = routePlan.nearestLive(tree, session);
    if (manager === null) return;
    const draft = { manager, kind: 'idle', waking: !p.batch, text: '' };
    o.write(session, { copies: [draft], notes: [] });
  };
  // Idle now: wake when its open tasks stop counting.
  const arm = (session: string): void => {
    const p = pending.get(session);
    const at = o.tasks.lapsesAt(session);
    if (p === undefined || at === null) return;
    p.timer?.cancel();
    p.timer = o.schedule(() => {
      p.timer = null;
      raise(session);
    }, at - o.now());
  };
  return {
    ended: (session: string, check: IdleCheck | null) => {
      drop(session);
      if (check?.later === true) pending.set(session, { batch: check.batch, timer: null });
    },
    observe: (event) => {
      if (event.parent !== undefined) return;
      if (event.type === 'msg.user') drop(event.session);
      if (event.type !== 'session.state') return;
      if (event.payload.state === 'idle') arm(event.session);
      else drop(event.session);
    },
    recheck: raise,
    forget: drop,
  };
};
