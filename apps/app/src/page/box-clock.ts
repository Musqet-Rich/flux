import type { Connection } from '../connection/connection.ts';
import type { Watched } from '../connection/watched.ts';

// The time by the clock of the box, as all times in the list are. `now` moves on every half a
// minute, and only while somebody watches it.
export interface BoxClock extends Watched<number> {
  // By how many milliseconds it is later than ours. The last one known, without a line.
  ahead: () => number;
}

const every = 30_000;

export const boxClock = (connection: Pick<Connection, 'now' | 'watch'>): BoxClock => {
  let ahead = 0;
  let now = Date.now();
  const watchers = new Set<{ changed: () => void }>();
  let stop: (() => void) | undefined;

  const read = (): void => {
    const line = connection.now();
    if (line.state === 'ready') ({ ahead } = line);
    now = Date.now() + ahead;
    for (const { changed } of watchers) changed();
  };
  const start = (): (() => void) => {
    const timer = setInterval(read, every);
    const unwatch = connection.watch(read);
    return () => {
      clearInterval(timer);
      unwatch();
    };
  };

  return {
    ahead: () => ahead,
    now: () => now,
    watch: (changed) => {
      const watcher = { changed };
      watchers.add(watcher);
      if (stop === undefined) {
        stop = start();
        read();
      }
      return () => {
        watchers.delete(watcher);
        if (watchers.size > 0) return;
        stop?.();
        stop = undefined;
      };
    },
  };
};
