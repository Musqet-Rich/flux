import type { DatabaseSync } from 'node:sqlite';

// The box-wide deliveries pause after a restart (ADR 0042 § 12), the `deliveries_paused` row, so
// it survives another restart. Set at a start that was not a self-update, when a `chain` manager
// exists (delivery/settle-restart.ts); lifted by the operator's first send to any `chain`
// manager, or "resume all" (create-delivery.ts `resumeAll`). While it is set no wake is sent, no
// breaker batch goes (storm-breaker.ts) and the daemon sends no compaction; § 10's stuck clocks
// read `paused` to wait too. Entries are still produced and queued as usual.

export interface RestartPause {
  paused: () => boolean;
  pause: (at: Date) => void;
  // True when it was set.
  lift: () => boolean;
}

export const restartPause = (db: DatabaseSync): RestartPause => {
  const read = db.prepare('SELECT 1 FROM deliveries_paused');
  const set = db.prepare('INSERT OR IGNORE INTO deliveries_paused (id, since) VALUES (1, ?)');
  const lift = db.prepare('DELETE FROM deliveries_paused');
  return {
    paused: () => read.get() !== undefined,
    pause: (at) => {
      set.run(at.toISOString());
    },
    lift: () => Number(lift.run().changes) > 0,
  };
};
