import type { TreeIndex } from '../tree/tree-index.ts';
import type { InboxStore } from './create-inbox-store.ts';
import type { Timer } from './idle-watch.ts';
import type { OpenTasks } from './open-tasks.ts';
import type { ProgressFlush } from './progress-flush.ts';
import { progressFlush } from './progress-flush.ts';
import type { DigestFlushOptions } from './digest-flush.ts';
import type { TurnRecord } from './late-record.ts';
import { lateRecord } from './late-record.ts';
import type { Draft, Drafts } from './route-drafts.ts';
import { routePlan } from './route-plan.ts';
import type { QuietProbe } from './subtree-quiet.ts';
import { subtreeQuiet } from './subtree-quiet.ts';

// § 6's late completion (ADR 0042): a `chain` manager whose campaign finishes after its last turn
// was judged still reports to its parent. The router records, per manager, its last turn that was
// not `operator`-only or `self` (route-turn.ts): whether a waking entry, or any `stopped`, went
// for it, and what a late report would say. The test runs when the manager is idle (not active
// under § 4's test), its subtree quiet and nothing due in its own inbox, digest flushes included
// (so a breaker-paused or held manager with a due flush waits). It is re-run whenever that may
// have become true: any session going idle or ending (the manager's own wake turn settles before
// its idle, so its inbox has drained by then), a hold ending and a process exit. It fires at most
// once per turn: a `done` that went only as a digest becomes a fresh waking `done`, which
// supersedes a queued digest copy; a turn with no `done` becomes a waking `stopped` with its reply
// tail and reports, digest when its question is a § 19 repeat or already waking in the parent's
// inbox. Never for the field marshal or an orphan, which have no live parent. The records are the
// routing marks' `late_turn` (late-record.ts), so they survive a closed agent and a daemon
// restart, after which each is judged again (`resume`, § 12), but for a manager with a session
// the restart caught mid-turn in its subtree, since settling's own idles produce nothing; only an
// archive or an unchain
// forgets one.

export interface LateCompletion {
  // The manager's turn that was not `operator`-only or `self` ended with these drafts.
  ended: (manager: string, drafts: Drafts, tally: Parameters<typeof lateRecord.of>[1]) => void;
  // Re-runs the test on the session and each of its ancestors.
  recheck: (session: string) => void;
  // After a start: re-runs the test on every manager with a record, but one with a session the
  // start caught mid-turn below it.
  resume: (interrupted: readonly string[]) => void;
  // A routed turn of the session ended: a manager the start cut for it may be judged again.
  turnEnded: (session: string) => void;
  // The session's agent was closed: its timer and progress flush go, its record stays.
  closed: (session: string) => void;
  forget: (session: string) => void;
  // § 6's progress flush, which rests on the same turn ends (progress-flush.ts).
  progress: ProgressFlush;
}

export interface LateOptions extends DigestFlushOptions {
  tree: () => TreeIndex;
  inbox: InboxStore;
  probe: QuietProbe;
  write: (child: string, drafts: Drafts) => void;
  // A manager kept active only by its own open task: a timer looks again once the task stops
  // counting (§ 4's 30 minutes), as § 22's idle lane does for a captain. The router's timers
  // run only while the gate is open and routing on, and `forget` cancels one.
  tasks: Pick<OpenTasks, 'lapsesAt'>;
  schedule: (run: () => void, ms: number) => Timer;
  // The manager waits on a PR (ADR 0058 § 5): its late `stopped` is digest; a late `done` wakes.
  waiting: (session: string) => boolean;
  marks: {
    late: (session: string) => string | null;
    setLate: (session: string, json: string | null) => void;
    lateSessions: () => string[];
  };
}

interface State {
  // Each armed timer with the lapse it was armed for.
  timers: Map<string, { at: number; timer: Timer }>;
  // Managers a start found with sessions caught mid-turn in their subtree, to those sessions:
  // not judged until each has ended a turn since, since settling's idles produce nothing.
  cut: Map<string, Set<string>>;
}

const save = (o: LateOptions, manager: string, r: TurnRecord): void => {
  o.marks.setLate(manager, lateRecord.write(r));
};

// `lapsed`: the manager's own open tasks no longer count, whatever the clock reads.
const qualifies = (o: LateOptions, manager: string, lapsed: boolean): boolean => {
  const tree = o.tree();
  const s = tree.get(manager);
  const own = (x: string): boolean => !(lapsed && x === manager) && o.probe.tasks(x);
  const probe = { ...o.probe, tasks: own };
  if (s?.chain !== true || s.archived === true || subtreeQuiet.active(s, probe)) return false;
  const quiet = subtreeQuiet.quiet(tree, o.inbox, manager, probe, { flush: o });
  return quiet && subtreeQuiet.nothingDue(o, manager);
};

const draftOf = (o: LateOptions, r: TurnRecord, parent: string, manager: string): Draft => {
  const reply = r.replySeq === undefined ? {} : { replySeq: r.replySeq };
  const base = { manager: parent, text: r.text, ...reply };
  if (r.done) return { ...base, kind: 'done', waking: true };
  const held = o.inbox
    .entries(parent, ['queued', 'in_flight'])
    .some((e) => e.child === manager && e.waking);
  return { ...base, kind: 'stopped', waking: !r.repeat && !held && !o.waiting(manager) };
};

const cancel = (st: State, manager: string): void => {
  st.timers.get(manager)?.timer.cancel();
  st.timers.delete(manager);
};

// Not yet: if the manager's own task still counts, look again when it lapses. A lapse that has
// moved (the session ran again, an operator turn included, which records nothing) replaces the
// timer, and one that fires before the lapse it finds arms again rather than taking it as lapsed.
const arm = (o: LateOptions, st: State, manager: string): void => {
  const at = o.tasks.lapsesAt(manager);
  if (at === null || st.timers.get(manager)?.at === at) return;
  cancel(st, manager);
  const timer = o.schedule(() => {
    st.timers.delete(manager);
    const now = o.tasks.lapsesAt(manager);
    fire(o, st, manager, now !== null && now <= o.now());
  }, at - o.now());
  st.timers.set(manager, { at, timer });
};

// Cut while a session the start caught mid-turn is still below it and live: one archived,
// detached or moved off since (or unchained above) no longer holds it back.
const stillCut = (o: LateOptions, st: State, manager: string): boolean => {
  const sessions = st.cut.get(manager);
  if (sessions === undefined) return false;
  const tree = o.tree();
  for (const s of sessions) {
    const below = s === manager || tree.ancestors(s).includes(manager);
    if (tree.get(s)?.archived === true || !below) sessions.delete(s);
  }
  if (sessions.size > 0) return true;
  st.cut.delete(manager);
  return false;
};

const fire = (o: LateOptions, st: State, manager: string, lapsed = false): void => {
  const r = lateRecord.read(o.marks.late(manager));
  const parent = routePlan.nearestLive(o.tree(), manager);
  if (r === null || r.woke || parent === null || stillCut(o, st, manager)) return;
  if (!qualifies(o, manager, lapsed)) {
    if (!lapsed) arm(o, st, manager);
    return;
  }
  cancel(st, manager);
  save(o, manager, { ...r, woke: true });
  o.write(manager, { copies: [draftOf(o, r, parent, manager)], notes: [] });
};

// The session no longer holds any manager back.
const uncut = (st: State, session: string): void => {
  for (const [m, sessions] of st.cut) {
    sessions.delete(session);
    if (sessions.size === 0) st.cut.delete(m);
  }
};

// Each recorded manager is judged, but one with sessions the start caught mid-turn below it is
// cut until each of them ends a turn (`turnEnded`), when the next recheck judges it.
const resume = (o: LateOptions, st: State, interrupted: readonly string[]): void => {
  const tree = o.tree();
  for (const m of o.marks.lateSessions()) {
    const below = interrupted.filter((s) => s === m || tree.ancestors(s).includes(m));
    if (below.length > 0) st.cut.set(m, new Set(below));
    else fire(o, st, m);
  }
};

export const lateCompletion = (o: LateOptions): LateCompletion => {
  const st: State = { timers: new Map(), cut: new Map() };
  const progress = progressFlush(o);
  return {
    progress,
    ended: (manager, drafts, tally) => {
      save(o, manager, lateRecord.of(drafts, tally));
      cancel(st, manager);
    },
    recheck: (session) => {
      for (const m of [session, ...o.tree().ancestors(session)]) fire(o, st, m);
    },
    resume: (interrupted) => {
      resume(o, st, interrupted);
    },
    turnEnded: (session) => {
      uncut(st, session);
    },
    closed: (session) => {
      cancel(st, session);
      progress.forget(session);
    },
    forget: (session) => {
      st.cut.delete(session);
      uncut(st, session);
      o.marks.setLate(session, null);
      cancel(st, session);
      progress.forget(session);
    },
  };
};
