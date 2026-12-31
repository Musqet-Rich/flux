import {
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import type { WentBack } from '../update/went-back.ts';

// When this box was last awake, and whether an update ended it: two small files in the data folder.
// They are no entries of the log, as one a minute would be copied to every box for ever
// (4-session-life, 3.2).
export interface LastAwake {
  // Nothing if there is no note or it cannot be read, so that nobody can say how long it was.
  readonly read: () => number | undefined;
  // Throws if it could not be written. The one before stays then.
  readonly write: (time: number) => void;
  // Whether an update left its mark before it ended fluxd, also a damaged one.
  readonly hasMark: () => boolean;
  // Whether that update was to this version. If another one starts, fluxd was ended before the switch, and
  // nobody can say by what.
  // One that was taken back before its version got to the mark counts too, but not a new try of the same.
  readonly isUpdate: (version: string, went?: WentBack) => boolean;
  // Leaves it, right before the switch to this version.
  readonly markUpdate: (version: string) => void;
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

// One that cannot be read is as one that is not there.
const textOf = (path: string): string => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
};

export const lastAwake = (folder: string): LastAwake => {
  const note = join(folder, 'last-awake');
  const mark = join(folder, 'updating');
  return {
    read: () => {
      const text = textOf(note);
      return whole.test(text) ? Number(text) : undefined;
    },
    write: (time) => {
      replace(note, `${String(Math.max(0, Math.trunc(time)))}\n`);
    },
    hasMark: () => existsSync(mark),
    isUpdate: (version, went) => {
      const text = textOf(mark);
      if (text === `${version}\n`) return true;
      return text === `${went?.from ?? ''}\n` && statSync(mark).mtimeMs <= (went?.since ?? 0);
    },
    markUpdate: (version) => {
      replace(mark, `${version}\n`);
    },
    removeMark: () => {
      rmSync(mark, { force: true });
    },
  };
};
