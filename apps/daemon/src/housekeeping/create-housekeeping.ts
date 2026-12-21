import type { DatabaseSync } from 'node:sqlite';

// The event log's upkeep (ADR 0063 slice 32): once a day, the first a minute after the start so
// it never slows one, the events of
// each deleted session gone quiet for longer than `keepMs` are deleted, then the file is
// compacted with `VACUUM`. Deleted means the operator deleted it (`sessions.deleted`), so no
// device lists it and nothing can open it again; the default keep of eight days outlasts the
// Spend page's week, which still counts a deleted session's tokens. A live session, an archived
// one and its log are never touched. `VACUUM` runs only after a prune that deleted something, as
// it rewrites the whole file and holds the database while it does.

export interface HousekeepingOptions {
  keepMs?: number;
  everyMs?: number;
  firstMs?: number;
  // Tests only: the clock.
  now?: () => number;
}

export interface Housekeeping {
  start: () => void;
  stop: () => void;
  // One pass; the number of events deleted.
  run: () => number;
}

const day = 24 * 60 * 60 * 1000;

const pruneSql = `
  DELETE FROM events WHERE session IN (
    SELECT s.session FROM sessions s
    WHERE s.deleted = 1 AND s.archived = 1
      AND NOT EXISTS (SELECT 1 FROM events e WHERE e.session = s.session AND e.ts >= ?)
  )`;

export const createHousekeeping = (
  db: DatabaseSync,
  options: HousekeepingOptions = {},
): Housekeeping => {
  const keepMs = options.keepMs ?? 8 * day;
  const everyMs = options.everyMs ?? day;
  const firstMs = options.firstMs ?? 60_000;
  const now = options.now ?? Date.now;
  const prune = db.prepare(pruneSql);
  let timer: NodeJS.Timeout | null = null;
  const run = (): number => {
    const cutoff = new Date(now() - keepMs).toISOString();
    const deleted = Number(prune.run(cutoff).changes);
    if (deleted > 0) db.exec('VACUUM');
    return deleted;
  };
  // A failed pass (a busy database, a full disk) is logged; the next day's tries again. The
  // `VACUUM` runs on the daemon's one thread, so how long it held everything up is logged too.
  const pass = (): void => {
    try {
      const started = now();
      const deleted = run();
      const took = `${String(Math.round((now() - started) / 1000))} s`;
      if (deleted > 0)
        console.log(`flux daemon: pruned ${deleted} events of deleted sessions in ${took}`);
    } catch (error) {
      console.error(`flux daemon: pruning the event log failed: ${String(error)}`);
    }
  };
  return {
    start: () => {
      if (timer !== null) return;
      const next = (ms: number): void => {
        timer = setTimeout(() => {
          pass();
          next(everyMs);
        }, ms);
        timer.unref();
      };
      next(firstMs);
    },
    stop: () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
    run,
  };
};
