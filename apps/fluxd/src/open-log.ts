import { join } from 'node:path';

import { DamagedFileError } from './log/damaged-file-error.ts';
import { explaining } from './log/explaining.ts';
import type { LogStore } from './log/log-store.ts';
import { logStore } from './log/log-store.ts';
import type { Members } from './members/members.ts';
import { StartError } from './start-error.ts';

export interface BoxLog {
  store: LogStore;
}

// Names the file, as the member list does for its own.
const open = (file: string, options: Omit<Parameters<typeof logStore>[0], 'file'>): LogStore => {
  try {
    return logStore({ file, ...options });
  } catch (error) {
    if (explaining.isUnread(error)) {
      throw new StartError(
        `fluxd cannot start, as the disk could not read or write the log ${file}. Nothing was put aside. See whether the disk is all right, and start it again.`,
      );
    }
    if (error instanceof DamagedFileError) {
      throw new StartError(
        `fluxd cannot start, as the log ${file} is damaged, and the new one that fluxd made of it is damaged too. Nothing was deleted. See whether the disk is all right, and start it again.`,
      );
    }
    const isSqlite = error instanceof Error && 'errcode' in error;
    if (!isSqlite) throw error;
    const code = JSON.stringify(error.errcode);
    throw new StartError(`the log ${file} cannot be used: SQLite error ${code}`);
  }
};

interface Needs {
  box: string;
  version: string;
  members: Members;
  // Says a sentence to the operator.
  warn: (sentence: string) => void;
  now?: () => number;
}

// The log of the box, once its members are loaded: which entries count depends on who is or was a
// full box (3-security, 2.4).
export const openLog = (
  folder: string,
  { box, version, members, warn, now = Date.now }: Needs,
): BoxLog => {
  const isFull = (id: string): boolean => members.isFull(id);
  const store = open(join(folder, 'log.db'), { box, version, isFull, say: warn, now });
  // At every start, so that it is not missed.
  if (store.putAside.length > 0) {
    const files = store.putAside.join(', ');
    warn(`what was damaged of the log is kept: ${files}. Delete all of it once you miss nothing.`);
  }
  // On a full disk too, in memory (1-log, 3.5).
  members.watch(store.membersChanged);
  return { store };
};
