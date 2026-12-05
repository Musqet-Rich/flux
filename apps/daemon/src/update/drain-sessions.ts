import type { SessionActivity } from './session-activity.ts';
import { updateTexts } from './update-texts.ts';

// The wait before a self-update's swap (ADR 0048): each busy session is warned once, and the
// update goes ahead when none is busy, when the cap runs out, or when the operator says now. With
// nobody busy it goes ahead at once and warns no one. A session waiting on a `flux_ask` is not
// warned while it waits: a write would put it back to running under the open ask. It is warned
// when it leaves the ask, if it is still busy then. A session that becomes busy during the wait
// (a new message) is warned too. Before a session is warned its background tasks' lapse is held
// where it stands (session-activity.ts `hold`), so the warning's own turn does not restart it.

const drainCapMs = 10 * 60_000;
// How often the wait restates itself to devices and looks again (a task's 30-minute lapse is a
// clock, not an event).
const tickMs = 30_000;

export interface Timer {
  cancel: () => void;
}

export interface DrainDeps {
  activity: Pick<SessionActivity, 'busy' | 'state' | 'onChange' | 'hold' | 'release'>;
  versions: { from: string; to: string };
  // Writes the warning into the session.
  warn: (session: string, text: string) => void;
  // The wait is on: how many sessions are busy, and when it ends regardless.
  progress: (busy: number, until: Date) => void;
  now?: () => number;
  schedule?: (run: () => void, ms: number) => Timer;
  capMs?: number;
}

export interface Drain {
  // The sessions warned, once the wait is over.
  done: Promise<string[]>;
  // The operator's "update now": the wait ends at once.
  now: () => void;
  // The swap failed after the wait: each session warned of a restart that will not come is told
  // the update is off (ADR 0048 § 8), with the same write as the warning.
  abandon: () => void;
}

const realSchedule = (run: () => void, ms: number): Timer => {
  const handle = setTimeout(run, ms);
  handle.unref();
  return {
    cancel: () => {
      clearTimeout(handle);
    },
  };
};

interface State {
  until: number;
  warned: Set<string>;
  // The busy count last told to devices; -1 to tell it again.
  told: number;
  finished: boolean;
}

// Warns each busy session not yet warned and not asking, and tells devices when the count moves.
const warnBusy = (deps: DrainDeps, st: State, busy: string[], now: number): void => {
  const { from, to } = deps.versions;
  for (const session of busy) {
    if (st.warned.has(session) || deps.activity.state(session) === 'waiting_user') continue;
    st.warned.add(session);
    deps.activity.hold(session);
    deps.warn(session, updateTexts.warning(from, to, st.until - now));
  }
  if (busy.length !== st.told) {
    st.told = busy.length;
    deps.progress(busy.length, new Date(st.until));
  }
};

export const drainSessions = (deps: DrainDeps): Drain => {
  const now = deps.now ?? Date.now;
  const schedule = deps.schedule ?? realSchedule;
  const st: State = {
    until: now() + (deps.capMs ?? drainCapMs),
    warned: new Set(),
    told: -1,
    finished: false,
  };
  const ended = Promise.withResolvers<string[]>();
  const timers: Timer[] = [];
  const off: (() => void)[] = [];
  const finish = (): void => {
    if (st.finished) return;
    st.finished = true;
    for (const stop of [...off, ...timers.map((t) => t.cancel)]) stop();
    deps.activity.release();
    ended.resolve([...st.warned]);
  };
  const look = (): void => {
    if (st.finished) return;
    const busy = deps.activity.busy();
    if (busy.length === 0) finish();
    else warnBusy(deps, st, busy, now());
  };
  const tick = (): void => {
    st.told = -1;
    look();
    if (!st.finished) timers.push(schedule(tick, tickMs));
  };
  look();
  if (!st.finished) {
    off.push(deps.activity.onChange(look));
    timers.push(schedule(finish, st.until - now()), schedule(tick, tickMs));
  }
  const abandon = (): void => {
    const text = updateTexts.abandoned(deps.versions.from, deps.versions.to);
    for (const session of st.warned) deps.warn(session, text);
  };
  return { done: ended.promise, now: finish, abandon };
};
