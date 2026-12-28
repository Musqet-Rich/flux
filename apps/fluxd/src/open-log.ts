import { join } from 'node:path';

import { DiskFullError } from './log/disk-full-error.ts';
import type { LogStore } from './log/log-store.ts';
import { logStore } from './log/log-store.ts';
import type { Members } from './members/members.ts';

export interface BoxLog {
  store: LogStore;
  // Whether what is worked out from the log fits who is a full box now. After a change of that it is
  // done at once, and only a full disk keeps it from being done. So call this again when there may
  // be room (1-log, 3.5).
  catchUp: () => boolean;
}

// The log of the box, once its members are loaded: which entries count depends on who is or was a
// full box (3-security, 2.4).
export const openLog = (
  folder: string,
  { box, version, members }: { box: string; version: string; members: Members },
): BoxLog => {
  const store = logStore({
    file: join(folder, 'log.db'),
    box,
    version,
    isFull: (id) => members.isFull(id),
  });
  const catchUp = (): boolean => {
    try {
      store.membersChanged();
      return true;
    } catch (error) {
      // The change of the members itself is made, and whoever made it must not think otherwise.
      if (error instanceof DiskFullError) return false;
      throw error;
    }
  };
  members.watch(() => {
    catchUp();
  });
  return { store, catchUp };
};
