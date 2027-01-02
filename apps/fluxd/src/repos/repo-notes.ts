import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { basename, isAbsolute, join } from 'node:path';

import { writeWhole } from '../aside/write-whole.ts';
import type { GitLink } from './git-record.ts';

export interface RepoNote extends GitLink {
  // Where git took it to be. The data folder may have moved since.
  readonly at: string;
  // Which folder for the worktrees it was noted in: see `top` below.
  readonly top: string;
}

export interface RepoNotes {
  // What tells the folder for the worktrees from a copy of it. It stays the same if the data folder is moved
  // on its disk. On another disk it is another one, as nothing tells that from a copy.
  readonly top: () => string;
  // Throws if it cannot be written.
  readonly write: (folder: string, note: RepoNote) => void;
  // Notes that git is about to forget this one. If the folder is back in the end, it counts as not locked.
  readonly begin: (folder: string, own: string) => void;
  // What was noted for this one, by its name alone.
  readonly of: (folder: string) => RepoNote | undefined;
  // The folders that there is a note for, whether they are there or not.
  readonly all: () => string[];
  readonly drop: (folder: string) => void;
  // Whether a file beside the worktrees is such a note by its name, or the start of one.
  readonly isNote: (name: string) => boolean;
}

const start = '.repo-';

// Beside each worktree that fluxd has locked lies a small file that says of which repo it is. Once somebody
// has deleted the folder, nothing else says that. As the two lie side by side, a note without its folder
// means that the folder was deleted, and not that its disk is away: then the note would be away too.
export const repoNotes = (top: string, isName: (name: string) => boolean): RepoNotes => {
  const file = (folder: string): string => join(top, start + basename(folder));
  const which = (): string => {
    const { ino, birthtimeNs } = statSync(top, { bigint: true });
    return `${String(ino)} ${String(birthtimeNs)}`;
  };
  const write: RepoNotes['write'] = (folder, { own, at, stamp, top: its }) => {
    writeWhole(file(folder), `${own}\n${at}\n${stamp}\n${its}\n`);
  };
  const of: RepoNotes['of'] = (folder) => {
    let text = '';
    try {
      text = readFileSync(file(folder), 'utf8');
    } catch {
      // There is none.
    }
    const [own = '', at = '', stamp = '', its = ''] = text.split('\n');
    return isAbsolute(own) && isAbsolute(at) ? { own, at, stamp, top: its } : undefined;
  };
  return {
    top: which,
    write,
    begin: (folder, own) => {
      const had = of(folder) ?? { at: folder, top: which() };
      write(folder, { ...had, own, stamp: '' });
    },
    of,
    all: () => {
      try {
        return readdirSync(top)
          .filter((name) => name.startsWith(start) && isName(name.slice(start.length)))
          .map((name) => join(top, name.slice(start.length)));
      } catch {
        // Mostly there was no worktree on this box yet.
        return [];
      }
    },
    drop: (folder) => {
      rmSync(file(folder), { force: true });
    },
    isNote: (name) =>
      name.startsWith(start) && isName(name.slice(start.length).replace(/\.new$/u, '')),
  };
};
