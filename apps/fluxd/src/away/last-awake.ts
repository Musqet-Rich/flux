import {
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

// When this box was last awake, and whether an update ended it: two small files in the data folder.
// They are no entries of the log, as one a minute would be copied to every box for ever
// (4-session-life, 3.2).
export interface LastAwake {
  // Nothing if there is no note or it cannot be read, so that nobody can say how long it was.
  readonly read: () => number | undefined;
  // Throws if it could not be written. The one before stays then.
  readonly write: (time: number) => void;
  // Whether an update left its mark before it ended fluxd.
  readonly isUpdate: () => boolean;
  // Leaves it. Only for an update that has waited for all running turns.
  readonly markUpdate: () => void;
  // Throws if it is still there.
  readonly removeMark: () => void;
}

// A time in milliseconds and the end of the line, without which it was not written to its end.
const whole = /^\d{1,15}\n$/u;

// Written beside it and then put in its place, so a kill leaves the old one or the new one.
const replace = (path: string, text: string): void => {
  const fresh = `${path}.new`;
  const file = openSync(fresh, 'w', 0o600);
  try {
    writeFileSync(file, text);
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
  renameSync(fresh, path);
};

export const lastAwake = (folder: string): LastAwake => {
  const note = join(folder, 'last-awake');
  const mark = join(folder, 'updating');
  return {
    read: () => {
      let text = '';
      try {
        text = readFileSync(note, 'utf8');
      } catch {
        // As with one that is not there.
      }
      return whole.test(text) ? Number(text) : undefined;
    },
    write: (time) => {
      replace(note, `${String(Math.max(0, Math.trunc(time)))}\n`);
    },
    isUpdate: () => existsSync(mark),
    markUpdate: () => {
      replace(mark, '');
    },
    removeMark: () => {
      rmSync(mark, { force: true });
    },
  };
};
