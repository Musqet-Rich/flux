import { DaemonError } from '../src/daemon-error.ts';
import type { WakeOutcome } from '../src/routing/create-inbox-store.ts';
import type { RouterHarness } from './router-harness.ts';
import { routerHarness } from './router-harness.ts';

// § 4's quiet test and § 22's idle lane driven by hand (ADR 0042, R4): a clock and timers the
// test moves (`advance` runs those due; `fire` runs every live one now, as a timer that fires a
// little early would), a hold it sets, and the turns the idle tests share. Tree as the router
// harness: fm > g, g2; g > c, c2.

interface Timer {
  at: number;
  run: () => void;
  live: boolean;
}

const minute = 60_000;
const report = 'status: built it / needs: none / next: wait';
const done = [{ level: 'done' as const, summary: report }];

const run = (timers: readonly Timer[]): void => {
  for (const timer of timers) {
    timer.live = false;
    timer.run();
  }
};

const create = () => {
  // `broken`: the hold check throws, as any routing fault might.
  const c = { t: 0, timers: [] as Timer[], held: new Set<string>(), broken: false };
  const schedule = (go: () => void, ms: number) => {
    const timer = { at: c.t + ms, run: go, live: true };
    c.timers.push(timer);
    return {
      cancel: () => {
        timer.live = false;
      },
    };
  };
  const live = (): Timer[] => c.timers.filter((x) => x.live);
  const advance = (ms: number): void => {
    c.t += ms;
    run(live().filter((x) => x.at <= c.t));
  };
  const held = (s: string): boolean => {
    if (c.broken) throw new DaemonError('internal', 'hold store unreadable');
    return c.held.has(s);
  };
  const options = { now: () => c.t, schedule, held };
  return {
    c,
    options,
    advance,
    fire: () => {
      run(live());
    },
    pending: () => live().length,
  };
};

const fromG = (t: RouterHarness, mode: 'each' | 'batch' = 'each') => ({
  provenance: ['manager:g'],
  writes: [t.from('g', 'build it', mode)],
});

// A turn from `g` that starts a background task and ends with it still running.
const withTask = (t: RouterHarness, session: string, mode: 'each' | 'batch' = 'each'): void => {
  t.turn(session, { ...fromG(t, mode), notifies: done, end: 'open' });
  const payload = { taskId: 'bg', toolUseId: 'u', description: 'watch CI', background: true };
  t.append(session, 'task.started', payload);
  t.finish(session);
};

const kinds = (t: RouterHarness, manager: string) =>
  t.entries(manager).map((e) => [e.child, e.kind, e.state, e.waking, e.idle]);

// `c` ends a turn from `g` with a task open: a done queued, an idle pending.
const pendingIdle = () => {
  const rig = create();
  const t = routerHarness(true, rig.options);
  withTask(t, 'c');
  return { rig, t };
};

// The wake carrying `g`'s in-flight entries ends with `outcome`.
const settleWake = (t: RouterHarness, outcome: WakeOutcome = 'failed'): void => {
  for (const e of t.inbox.entries('g', ['in_flight'])) t.inbox.settle('g', e.wakeSeq ?? 0, outcome);
};

// The kinds of `manager`'s queued entries about `child`.
const queuedAbout = (t: RouterHarness, manager: string, child: string) =>
  t.inbox.entries(manager, ['queued']).flatMap((e) => (e.child === child ? [e.kind] : []));

export const quietRig: {
  pendingIdle: typeof pendingIdle;
  settleWake: typeof settleWake;
  queuedAbout: typeof queuedAbout;
  create: typeof create;
  fromG: typeof fromG;
  withTask: typeof withTask;
  kinds: typeof kinds;
  minute: number;
  report: string;
  done: typeof done;
} = { pendingIdle, settleWake, queuedAbout, create, fromG, withTask, kinds, minute, report, done };
