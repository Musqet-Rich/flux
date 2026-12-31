import { chmodSync, copyFileSync, fstatSync, ftruncateSync, statSync } from 'node:fs';
import { join } from 'node:path';

// What fluxd prints as a service. The starter opens the file, only for this user, and has fluxd write to
// the end of it, so it also has what went wrong before there was a fluxd (starter.sh).
const name = 'fluxd-output.txt';
// The one before, once the first was full.
const beforeName = 'fluxd-output.before.txt';

// In bytes. The starter has the same number, for a fluxd that never gets as far as this.
const most = 1_000_000;
const stdout = 1;

// Makes room for a text of so many bytes that is about to be printed. The file stays the one that this
// program has open, so it is emptied and not renamed. Does nothing if what is printed goes elsewhere.
const makeRoom = (folderOf: () => string, bytes: number, open = stdout): void => {
  try {
    const folder = folderOf();
    const file = join(folder, name);
    const there = statSync(file, { throwIfNoEntry: false });
    const own = fstatSync(open);
    if (there?.ino !== own.ino || there.dev !== own.dev || own.size + bytes <= most) return;
    const before = join(folder, beforeName);
    copyFileSync(file, before);
    chmodSync(before, 0o600);
    ftruncateSync(open);
  } catch {
    // Such as a full disk. Then it goes on as it is: no fluxd ends because of what it says.
  }
};

export const outputFile: {
  name: string;
  beforeName: string;
  most: number;
  makeRoom: typeof makeRoom;
} = { name, beforeName, most, makeRoom };
