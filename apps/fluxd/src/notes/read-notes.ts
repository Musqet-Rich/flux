import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { dirname } from 'node:path';

import { shownNotes } from './shown-notes.ts';

// `none`: there is no such file. `odd`: there is something else in its place, or it cannot be read.
export type NotesFound = { readonly text: string } | 'none' | 'odd';

// Neither a link, which could lead to a key, nor a pipe that never ends.
const asFile = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

const isMissing = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && error.code === 'ENOENT';

const firstBytes = (file: number): Uint8Array => {
  const into = Buffer.alloc(shownNotes.most + 1);
  return into.subarray(0, readSync(file, into, 0, into.length, 0));
};

// Whether what was opened is a file that has this name and no other, in a real folder. Asked once it is
// open, so nothing can be put in its place after that. A second name could be that of a key.
const isInItsPlace = (file: number, path: string): boolean => {
  const opened = fstatSync(file);
  const there = lstatSync(path);
  return (
    opened.isFile() &&
    opened.nlink === 1 &&
    lstatSync(dirname(path)).isDirectory() &&
    opened.dev === there.dev &&
    opened.ino === there.ino
  );
};

// Any agent of this box can put something else in the place of the file, or of its folder. In one go, as
// what is found has to go into the same write as a clear. It is a small file on the disk of this box.
export const readNotes = (path: string): NotesFound => {
  try {
    const file = openSync(path, asFile);
    try {
      return isInItsPlace(file, path) ? { text: shownNotes.textOf(firstBytes(file)) } : 'odd';
    } finally {
      closeSync(file);
    }
  } catch (error) {
    return isMissing(error) ? 'none' : 'odd';
  }
};
