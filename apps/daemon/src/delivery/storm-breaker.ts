import type { DatabaseSync } from 'node:sqlite';

// A `chain` manager's breaker (ADR 0042 § 11). More than 24 wake turns in a rolling 60 minutes
// trips it: the 25th paced wake is not sent, deliveries to the manager pause, and one `storm`
// push says so. Its waking entries then go to the phone in one batched push 10 minutes after the
// trip and at most hourly after that (create-storms.ts). Only the operator resets it, by sending
// to the manager (or taps "release", `sessions.release`), which also clears the rolling count. Entries riding along
// with the operator's message are not wakes here: delivery counts only paced ones.
//
// The trip time is the `breaker` column, so a tripped breaker survives a restart and the tree
// row's `paused` chip reads it. Across a restart (§ 12) the rolling count is rebuilt from the
// logged `wake` rows without `operator` since it last started over (`breaker_since`, a trip or a
// reset), and a batch slot that passed while the daemon was down, or while § 12's deliveries
// pause held it (restart-pause.ts), goes at once (`breaker_batch`, the last batch that ran). No
// slot is armed at a start until the restart's settling has run (`resume`, from delivery's look).

export interface StormTimer {
  cancel: () => void;
}

export interface BreakerDeps {
  db: DatabaseSync;
  now: () => number;
  schedule: (run: () => void, ms: number) => StormTimer;
  // The episode's one `storm` push.
  tripped: (manager: string) => void;
  // A batch slot: the manager's waking entries go to the phone in one push; false when it was
  // skipped (routing off), which passes the slot unrecorded.
  batch: (manager: string) => boolean;
  // § 12's deliveries pause is set: a slot waits for it to lift.
  restartPaused: () => boolean;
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
  // Rebuilds the rolling counts from the log (once, at a start).
  rebuild: () => void;
  // Arms each tripped breaker's next batch slot, at once if one has passed unsent: once a start's
  // settling has run, and when § 12's deliveries pause lifts.
  resume: () => void;
  stop: () => void;
}

const windowMs = 60 * 60_000;
const limit = 24;
const firstBatchMs = 10 * 60_000;
const batchEveryMs = 60 * 60_000;

// The first slot after `after`: 10 minutes after the trip, then hourly.
const nextSlot = (trippedAt: number, after: number): number => {
  const first = trippedAt + firstBatchMs;
  if (after < first) return first;
  return first + (Math.floor((after - first) / batchEveryMs) + 1) * batchEveryMs;
};

const iso = (at: number): string => new Date(at).toISOString();

const statements = (db: DatabaseSync) => ({
  get: db.prepare('SELECT breaker, breaker_batch FROM sessions WHERE session = ?'),
  set: db.prepare(
    'UPDATE sessions SET breaker = ?, breaker_since = ?, breaker_batch = NULL WHERE session = ?',
  ),
  batched: db.prepare('UPDATE sessions SET breaker_batch = ? WHERE session = ?'),
  tripped: db.prepare(
    'SELECT session FROM sessions WHERE breaker IS NOT NULL AND chain = 1 AND archived = 0',
  ),
  managers: db.prepare(
    'SELECT session, breaker_since FROM sessions WHERE chain = 1 AND archived = 0',
  ),
  // Paced wakes only: a ride's row says `operator`.
  wakes: db.prepare(
    `SELECT ts FROM events WHERE session = ? AND type = 'wake' AND parent IS NULL AND ts > ?
      AND COALESCE(json_extract(payload, '$.operator'), 0) = 0 ORDER BY seq`,
  ),
});

interface Core {
  d: BreakerDeps;
  st: ReturnType<typeof statements>;
  wakes: Map<string, number[]>;
  timers: Map<string, StormTimer>;
  rebuilt: boolean;
}

const parsed = (value: unknown): number | null =>
  typeof value === 'string' ? Date.parse(value) : null;

const trippedAt = (c: Core, manager: string): number | null =>
  parsed(c.st.get.get(manager)?.['breaker']);

// The slot after the last batch, or the first: due now when it has already passed.
const dueSlot = (c: Core, manager: string, since: number): number => {
  const last = parsed(c.st.get.get(manager)?.['breaker_batch']);
  return last === null ? since + firstBatchMs : nextSlot(since, last);
};

// The batch at `at`, and each slot after it while the breaker stays tripped (the session store
// clears it when the manager loses `chain` or is archived, so its timer stops at the next slot).
// A slot that comes while § 12's deliveries pause is set waits for the pause to lift (`resume`).
// A fault in a batch is logged, never thrown into the timer.
const arm = (c: Core, manager: string, at: number): void => {
  c.timers.get(manager)?.cancel();
  const fire = (): void => {
    c.timers.delete(manager);
    try {
      const since = trippedAt(c, manager);
      if (since === null || c.d.restartPaused()) return;
      const t = c.d.now();
      arm(c, manager, nextSlot(since, t));
      if (c.d.batch(manager)) c.st.batched.run(iso(t), manager);
    } catch (error) {
      console.error(`flux daemon: session ${manager}: breaker batch failed: ${String(error)}`);
    }
  };
  c.timers.set(manager, c.d.schedule(fire, Math.max(0, at - c.d.now())));
};

const trip = (c: Core, manager: string, at: number): void => {
  c.st.set.run(iso(at), iso(at), manager);
  c.wakes.delete(manager);
  arm(c, manager, at + firstBatchMs);
  c.d.tripped(manager);
};

// Each manager's paced wakes inside the window since its count last started over, from the log.
const rebuild = (c: Core): void => {
  c.rebuilt = true;
  const t = c.d.now();
  for (const row of c.st.managers.all()) {
    const manager = String(row['session']);
    const from = Math.max(t - windowMs, parsed(row['breaker_since']) ?? -Infinity);
    const wakes = c.st.wakes.all(manager, iso(from)).map((w) => Date.parse(String(w['ts'])));
    if (wakes.length > 0) c.wakes.set(manager, wakes);
  }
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
  c.st.set.run(null, iso(c.d.now()), manager);
  c.wakes.delete(manager);
  c.timers.get(manager)?.cancel();
  c.timers.delete(manager);
  return true;
};

export const stormBreaker = (d: BreakerDeps): StormBreaker => {
  const c: Core = {
    d,
    st: statements(d.db),
    wakes: new Map(),
    timers: new Map(),
    rebuilt: false,
  };
  return {
    admit: (manager) => admit(c, manager),
    unadmit: (manager) => {
      unadmit(c, manager);
    },
    paused: (manager) => trippedAt(c, manager) !== null,
    reset: (manager) => reset(c, manager),
    rebuild: () => {
      if (!c.rebuilt) rebuild(c);
    },
    resume: () => {
      if (!c.rebuilt) rebuild(c);
      for (const row of c.st.tripped.all()) {
        const manager = String(row['session']);
        const since = trippedAt(c, manager);
        if (since !== null) arm(c, manager, dueSlot(c, manager, since));
      }
    },
    stop: () => {
      for (const t of c.timers.values()) t.cancel();
      c.timers.clear();
    },
  };
};
