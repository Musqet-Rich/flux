import type { SessionWaits, Wake } from './create-session-waits.ts';

// A manager's `/compact` that found its session busy (ADR 0056): kept, one per session, the latest
// replacing the one before, and tried again until it runs or never can. It is tried as the
// session's state changes or its supervisor lets go of writes (create-session-waits.ts), and on a
// timer besides, since a nudge sequence may end after the idle that would have let it run. An
// archive drops it; so does any refusal other than busy (the session went down), which `run`
// throws. Held in memory only: a daemon restart forgets it, as it forgets a `flux_session_wait`.

// Resolves true once the `/compact` is sent, false while the session is still busy; throws when
// it never can be.
export type CompactRun = () => Promise<boolean>;

export interface CompactQueue {
  queue: (session: string, run: CompactRun) => void;
  // A `/compact` that ran at once makes the kept one moot.
  drop: (session: string) => void;
  pending: (session: string) => boolean;
  // The daemon's stop: every kept one is dropped and a later one is not kept.
  stop: () => void;
}

export interface Timer {
  cancel: () => void;
}

export interface CompactQueueOptions {
  waits: Pick<SessionWaits, 'watch'>;
  schedule?: (run: () => void, ms: number) => Timer;
}

// How often a kept `/compact` is tried with nothing logged for its session.
const retryMs = 15_000;

interface Kept {
  run: CompactRun;
  trying: boolean;
  again: boolean;
  stop: () => void;
}

const interval = (run: () => void, ms: number): Timer => {
  const id = setInterval(run, ms);
  id.unref();
  return {
    cancel: () => {
      clearInterval(id);
    },
  };
};

type Held = Map<string, Kept>;

const drop = (kept: Held, session: string, k: Kept): void => {
  k.stop();
  if (kept.get(session) === k) kept.delete(session);
};

// One try; true when a wake came while it ran and it ended still busy, or was replaced while it
// ran, so it goes again.
const once = async (kept: Held, session: string, k: Kept): Promise<boolean> => {
  k.trying = true;
  k.again = false;
  const { run } = k;
  try {
    const sent = await run();
    // A later `/compact` that replaced this one while it ran is still to be sent.
    const replaced = k.run !== run;
    if (sent && !replaced) drop(kept, session, k);
    return (!sent || replaced) && k.again;
  } catch (error) {
    // A later `/compact` that replaced this one while it ran is still to be tried, at once: the
    // refusal was not busy, so no wake need come first.
    const replaced = k.run !== run;
    if (!replaced) drop(kept, session, k);
    const what = replaced ? 'failed; the one that replaced it is tried' : 'was dropped';
    console.error(`flux daemon: a queued /compact for ${session} ${what}: ${String(error)}`);
    return replaced;
  } finally {
    k.trying = false;
  }
};

// One try at a time, and none once it is no longer the kept one; a wake while one runs tries
// again once it ends still busy.
const attempt = async (kept: Held, session: string, k: Kept): Promise<void> => {
  if (k.trying) {
    k.again = true;
    return;
  }
  if (kept.get(session) === k && (await once(kept, session, k))) await attempt(kept, session, k);
};

const wake =
  (kept: Held, session: string, k: Kept): Wake =>
  (event, quiet) => {
    if (quiet) return;
    if (event === 'archived') drop(kept, session, k);
    else if (event === 'settled' || event.type === 'session.state') void attempt(kept, session, k);
  };

export const createCompactQueue = (options: CompactQueueOptions): CompactQueue => {
  const kept: Held = new Map();
  const schedule = options.schedule ?? interval;
  let stopped = false;
  return {
    queue: (session, run) => {
      if (stopped) return;
      const held = kept.get(session);
      if (held !== undefined) {
        held.run = run;
        return;
      }
      const k: Kept = { run, trying: false, again: false, stop: () => {} };
      const unwatch = options.waits.watch(session, wake(kept, session, k));
      const timer = schedule(() => {
        void attempt(kept, session, k);
      }, retryMs);
      k.stop = () => {
        unwatch();
        timer.cancel();
      };
      kept.set(session, k);
    },
    drop: (session) => {
      const k = kept.get(session);
      if (k !== undefined) drop(kept, session, k);
    },
    pending: (session) => kept.has(session),
    stop: () => {
      stopped = true;
      for (const [session, k] of kept) drop(kept, session, k);
    },
  };
};
