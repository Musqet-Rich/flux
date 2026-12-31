import { mkdirSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';

import { readNotes } from './read-notes.ts';

export interface Notes {
  // Where a manager keeps its notes (6-director, 2).
  readonly path: (session: string) => string;
  // Makes the file, empty, if nothing is there. Without it the agent can still make its own.
  readonly begin: (session: string) => void;
  // What stands in the file, cut if it is too long for the log. Nothing if there is no such file, or
  // something else in its place: that is said once, until it is a file again.
  readonly read: (session: string) => string | undefined;
  // Of a session that is about to be erased. Rejects if they cannot be deleted.
  readonly forget: (session: string) => Promise<void>;
}

// The notes of the managers of a box, a file for each, in the data folder. So they outlive a cleared
// context and a worktree, and get into no commit. Any agent of this box can read and change them.
export const openNotes = (data: string, warn: (sentence: string) => void): Notes => {
  const folder = join(data, 'notes');
  const path = (session: string): string => join(folder, `${session}.md`);
  const odd = new Set<string>();
  try {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
  } catch {
    // Said once somebody is to have notes.
  }
  return {
    path,
    begin: (session) => {
      try {
        // Never through a link, and never over what is there.
        writeFileSync(path(session), '', { flag: 'wx', mode: 0o600 });
      } catch {
        // It is there, or reading it will say what is wrong.
      }
    },
    read: (session) => {
      const found = readNotes(path(session));
      if (found !== 'odd') odd.delete(session);
      else if (!odd.has(session)) {
        odd.add(session);
        warn(
          `Flux does not read the notes in ${path(session)}: that is no ordinary file, or not to be read.`,
        );
      }
      return typeof found === 'string' ? undefined : found.text;
    },
    // An agent may have made a folder of that name.
    forget: (session) => rm(path(session), { recursive: true, force: true }),
  };
};
