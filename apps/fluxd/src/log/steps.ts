import { DamagedEntryError } from './damaged-entry-error.ts';
import type { Change, Facts } from './facts.ts';

// Whatever `logStore` is asked for goes through here.
export interface Steps {
  // Runs it. If it meets an entry that was damaged on the disk since, everything is worked out
  // again without that entry, which takes seconds for a large log, and it is run once more: a value
  // then has the version before. In the end those who watch are told what changed.
  run: <T>(step: () => T) => T;
  watch: (listener: (change: Change) => void) => () => void;
  // How often a step may have changed what is read of this session, since the log was opened. As long as
  // that is the same, so is all that is read of it.
  timesChanged: (session: string) => number;
}

// More than once only if the disk goes on damaging what is read.
const tries = 3;

export const steps = (known: Facts, version: string): Steps => {
  const listeners = new Set<(change: Change) => void>();
  const times = new Map<string, number>();
  const withoutDamaged = <T>(step: () => T, left: number): T => {
    try {
      return step();
    } catch (error) {
      if (!(error instanceof DamagedEntryError) || left === 0) throw error;
      known.leaveOutDamaged(version);
      return withoutDamaged(step, left - 1);
    }
  };
  const run: Steps['run'] = (step) => {
    const result = withoutDamaged(step, tries);
    const change = known.changes();
    // Before anybody is told, as whoever hears of it reads.
    for (const session of change.sessions) times.set(session, (times.get(session) ?? 0) + 1);
    if (change.sessions.size + change.kinds.size > 0) {
      for (const listener of listeners) listener(change);
    }
    return result;
  };
  return {
    run,
    // A step that was undone may have left something to be told.
    timesChanged: (session) => run(() => times.get(session) ?? 0),
    watch: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};
