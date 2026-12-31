import type { LogStore } from '../log/log-store.ts';

// So many new sessions may the sessions of one box open within 24 hours (6-director, 2). It is far above what
// work needs, and ends what opens and closes without end.
const most = 200;

const hour = 60 * 60_000;
const day = 24 * hour;

// When a session may open one again, or nothing if it may now. It goes by the log, so a restart forgets
// nothing, and one that was closed or deleted since counts too. What stands in the log as later than now was
// written before the clock was set back, and could keep them waiting for ever.
const until = (log: LogStore, now: number): number | undefined => {
  const opened = log.openedBySessions(now - day).filter((at) => at <= now);
  const first = opened.at(-most);
  return first === undefined ? undefined : first + day;
};

export const openLimit = { most, day, until };
