import type { DatabaseSync } from 'node:sqlite';

// A `chain` manager's breaker (ADR 0042 § 11). More than 24 wake turns in a rolling 60 minutes
// trips it: the 25th paced wake is not sent, deliveries to the manager pause, and one `storm`
// push says so. Its waking entries then go to the phone in one batched push 10 minutes after the
// trip and at most hourly after that (create-storms.ts). Only the operator resets it, by sending
// to the manager (or taps "release", `sessions.release`), which also clears the rolling count. Entries riding along
// with the operator's message are not wakes here: delivery counts only paced ones.
//
// The trip time is the `breaker` column, so a tripped breaker survives a restart and the tree
// row's `paused` chip reads it. The rolling count is memory only: rebuilding it from the logged
// `wake` rows without `operator` is S2-17's.

export interface StormTimer {
  cancel: () => void;
}

export interface BreakerDeps {
  db: DatabaseSync;
  now: () => number;
  schedule: (run: () => void, ms: number) => StormTimer;
  // The episode's one `storm` push.
  tripped: (manager: string) => void;
  // A batch slot: the manager's waking entries go to the phone in one push.
  batch: (manager: string) => void;
}

export interface StormBreaker {
  // A paced wake is about to go: false, tripping the breaker, when it would be the 25th in 60
  // minutes.
  admit: (manager: string) => boolean;
  // The admitted wake was refused before it was sent: it is taken off the count.
  unadmit: (manager: string) => void;
  paused: (manager: string) => boolean;
  // The operator sent to it: a tripped breaker resets, its count with it. True when it was tripped.
  reset: (manager: string) => boolean;
  // Arms each tripped breaker's next batch slot (after a start).
  resume: () => void;
  stop: () => void;
}

const windowMs = 60 * 60_000;
const limit = 24;
const firstBatchMs = 10 * 60_000;
const batchEveryMs = 60 * 60_000;

// The first slot not yet passed: 10 minutes after the trip, then hourly.
const nextSlot = (trippedAt: number, now: number): number => {
  const first = trippedAt + firstBatchMs;
  if (now <= first) return first;
  return first + Math.ceil((now - first) / batchEveryMs) * batchEveryMs;
};

const statements = (db: DatabaseSync) => ({
  get: db.prepare('SELECT breaker FROM sessions WHERE session = ?'),
  set: db.prepare('UPDATE sessions SET breaker = ? WHERE session = ?'),
  tripped: db.prepare(
    'SELECT session, breaker FROM sessions WHERE breaker IS NOT NULL AND chain = 1 AND archived = 0',
  ),
});

interface Core {
  d: BreakerDeps;
  st: ReturnType<typeof statements>;
  wakes: Map<string, number[]>;
  timers: Map<string, StormTimer>;
}

const trippedAt = (c: Core, manager: string): number | null => {
  const value = c.st.get.get(manager)?.['breaker'];
  return typeof value === 'string' ? Date.parse(value) : null;
};

// The batch at `at`, and each slot after it while the breaker stays tripped (the session store
// clears it when the manager loses `chain` or is archived, so its timer stops at the next slot).
// A fault in a batch is logged, never thrown into the timer.
const arm = (c: Core, manager: string, at: number): void => {
  c.timers.get(manager)?.cancel();
  const fire = (): void => {
    c.timers.delete(manager);
    try {
      const since = trippedAt(c, manager);
      if (since === null) return;
      arm(c, manager, nextSlot(since, c.d.now() + 1));
      c.d.batch(manager);
    } catch (error) {
      console.error(`flux daemon: session ${manager}: breaker batch failed: ${String(error)}`);
    }
  };
  c.timers.set(manager, c.d.schedule(fire, at - c.d.now()));
};

const trip = (c: Core, manager: string, at: number): void => {
  c.st.set.run(new Date(at).toISOString(), manager);
  c.wakes.delete(manager);
  arm(c, manager, at + firstBatchMs);
  c.d.tripped(manager);
};

const admit = (c: Core, manager: string): boolean => {
  const t = c.d.now();
  const recent = (c.wakes.get(manager) ?? []).filter((at) => at > t - windowMs);
  if (recent.length >= limit) {
    trip(c, manager, t);
    return false;
  }
  c.wakes.set(manager, [...recent, t]);
  return true;
};

// A paced wake admitted but refused before it was sent (`conflict`) is not a wake.
const unadmit = (c: Core, manager: string): void => {
  c.wakes.set(manager, (c.wakes.get(manager) ?? []).slice(0, -1));
};

const reset = (c: Core, manager: string): boolean => {
  if (trippedAt(c, manager) === null) return false;
  c.st.set.run(null, manager);
  c.wakes.delete(manager);
  c.timers.get(manager)?.cancel();
  c.timers.delete(manager);
  return true;
};

export const stormBreaker = (d: BreakerDeps): StormBreaker => {
  const c: Core = { d, st: statements(d.db), wakes: new Map(), timers: new Map() };
  return {
    admit: (manager) => admit(c, manager),
    unadmit: (manager) => {
      unadmit(c, manager);
    },
    paused: (manager) => trippedAt(c, manager) !== null,
    reset: (manager) => reset(c, manager),
    resume: () => {
      for (const row of c.st.tripped.all()) {
        const manager = String(row['session']);
        arm(c, manager, nextSlot(Date.parse(String(row['breaker'])), d.now()));
      }
    },
    stop: () => {
      for (const t of c.timers.values()) t.cancel();
      c.timers.clear();
    },
  };
};
