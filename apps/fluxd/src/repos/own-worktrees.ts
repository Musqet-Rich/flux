import { type Dirent, lstatSync, readdirSync, renameSync } from 'node:fs';
import { lstat, readdir, realpath, rm } from 'node:fs/promises';
import { basename, dirname, join, sep } from 'node:path';

import { errorCode } from '../error-code.ts';
import { repoNotes, type RepoNotes } from './repo-notes.ts';

const uuid = String.raw`[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}`;
const own = new RegExp(`^(?<session>${uuid})-(?<number>\\d{1,15})$`, 'u');
// Hidden, and with a letter of its own at the end, so that two of one name are no trouble.
const aside = new RegExp(`^\\.gone-(?<name>${uuid}-\\d{1,15})-${uuid}$`, 'u');

// Only git is ever told of such a place.
const lost = new RegExp(`^\\.lost-(?<name>${uuid}-\\d{1,15})$`, 'u');

// A worktree while it is being made. Nobody else gives a folder such a name, so what has it may be deleted.
const making = new RegExp(`^\\.making-(?<session>${uuid})-${uuid}$`, 'u');

export interface Standing {
  readonly folder: string;
  // As its agent knows the session that it was made for.
  readonly session: string;
  // When something was last put right into it or taken out of it.
  readonly changed: number;
}

export interface OwnWorktrees {
  // The folder for them.
  readonly top: string;
  // Which repo each is of.
  readonly notes: RepoNotes;
  // Where one is made for the session of this folder, before it gets its place.
  readonly makingFor: (folder: string) => string;
  // All that a fluxd that is gone had begun to make. No agent ever worked in them: whoever clears up the
  // folder for them may delete them, and need not ask git.
  readonly unfinished: () => string[];
  // Whether git was told of a place where one is being made.
  readonly isMaking: (name: string) => boolean;
  // This folder, or the one with the next number that is free: with nothing there, whatever it is, and no
  // note of one that git still has to forget.
  readonly freeFor: (folder: string) => string;
  // All of the same session as this folder that there is a note of, whatever their numbers are.
  readonly notedLike: (folder: string) => string[];
  // The folder for a session and its term. Once it is made the number can be a higher one.
  readonly pathOf: (session: string, term: number) => string;
  // The folder of a session, and whether it is in the folder for them, by its name alone.
  readonly at: (folder: string) => { folder: string; isOwn: boolean };
  // Whether this is a folder that Flux made for this session, looked up anew each time: right in the
  // folder for them, under a name that it gives, and no link.
  readonly standing: (folder: string, session: string) => Promise<'ours' | 'gone' | 'other'>;
  readonly isThere: (folder: string) => boolean;
  // Whether this is the name of that folder, or one that it has while it is taken away or forgotten.
  readonly isNameOf: (name: string, folder: string) => boolean;
  // A place beside it at which nothing ever is, in this folder for them.
  readonly nowhere: (top: string, folder: string) => string;
  // Whether a folder that the log gives a session is there no more. One that moved with the data folder
  // is: its next worktree would be made in its place, over the work in it.
  readonly isGone: (folder: string) => boolean;
  // Puts it out of the way in one go, and gives back where.
  readonly putAside: (folder: string) => string;
  // Deletes one that was put aside. Rejects if some of it cannot be.
  readonly clear: (put: string) => Promise<void>;
  // All that are there under a name that Flux gives.
  readonly all: () => Promise<Standing[]>;
  // Those that a fluxd that is gone had put aside and not deleted, with the place each had.
  readonly left: () => { readonly put: string; readonly was: string }[];
}

const isThere = (folder: string): boolean =>
  lstatSync(folder, { throwIfNoEntry: false }) !== undefined;

const standingIn = async (top: string): Promise<Standing[]> => {
  // Mostly there was no worktree on this box yet.
  const names = await readdir(top).catch((): string[] => []);
  const found = await Promise.all(
    names.map(async (name): Promise<Standing[]> => {
      const session = own.exec(name)?.groups?.['session'];
      if (session === undefined) return [];
      const folder = join(top, name);
      const there = await lstat(folder).catch(() => null);
      return there?.isDirectory() === true ? [{ folder, session, changed: there.mtimeMs }] : [];
    }),
  );
  return found.flat();
};

const leftIn = (top: string): ReturnType<OwnWorktrees['left']> => {
  let all: Dirent[];
  try {
    all = readdirSync(top, { withFileTypes: true });
  } catch {
    // Mostly there was no worktree on this box yet.
    return [];
  }
  return all.flatMap((one) => {
    const name = aside.exec(one.name)?.groups?.['name'];
    const isOne = one.isDirectory() && name !== undefined;
    return isOne ? [{ put: join(top, one.name), was: join(top, name) }] : [];
  });
};

const sessionIn = (name: string): string | undefined => own.exec(name)?.groups?.['session'];

const isNameOf = (name: string, folder: string): boolean => {
  const its = basename(folder);
  const session = making.exec(name)?.groups?.['session'];
  return (
    [name, lost.exec(name)?.groups?.['name'], aside.exec(name)?.groups?.['name']].includes(its) ||
    (session !== undefined && session === sessionIn(its))
  );
};

const unfinishedIn = (top: string): string[] => {
  try {
    return readdirSync(top)
      .filter((name) => making.test(name))
      .map((name) => join(top, name));
  } catch {
    // Mostly there was no worktree on this box yet.
    return [];
  }
};

const nextAfter = (folder: string): string => {
  const { session = '', number = '' } = own.exec(basename(folder))?.groups ?? {};
  return join(dirname(folder), `${session}-${String(Number(number) + 1)}`);
};

// The folder in the data folder that holds the worktrees of the sessions of this box.
export const ownWorktrees = (data: string): OwnWorktrees => {
  const top = join(data, 'worktrees');
  const isGone = (folder: string): boolean =>
    !isThere(folder) && !isThere(join(top, basename(folder)));
  const notes = repoNotes(top, (name) => own.test(name));
  const freeFor = (folder: string): string =>
    isThere(folder) || notes.of(folder) !== undefined ? freeFor(nextAfter(folder)) : folder;
  return {
    top,
    notes,
    makingFor: (folder) =>
      join(top, `.making-${sessionIn(basename(folder)) ?? ''}-${crypto.randomUUID()}`),
    unfinished: () => unfinishedIn(top),
    isMaking: (name) => making.test(name),
    freeFor,
    notedLike: (folder) =>
      notes.all().filter((one) => sessionIn(basename(one)) === sessionIn(basename(folder))),
    pathOf: (session, term) => join(top, `${session}-${String(term)}`),
    at: (folder) => ({ folder, isOwn: folder.startsWith(top + sep) }),
    standing: async (folder, session) => {
      if (own.exec(basename(folder))?.groups?.['session'] !== session) return 'other';
      try {
        // Also if the data folder itself is behind a link.
        const [real, where] = await Promise.all([realpath(top), realpath(dirname(folder))]);
        if (real !== where) return 'other';
        return (await lstat(folder)).isDirectory() ? 'ours' : 'other';
      } catch (error) {
        if (errorCode(error) === 'ENOENT') return isGone(folder) ? 'gone' : 'other';
        throw error;
      }
    },
    isThere,
    isNameOf,
    nowhere: (beside, folder) => join(beside, `.lost-${basename(folder)}`),
    isGone,
    putAside: (folder) => {
      const put = join(dirname(folder), `.gone-${basename(folder)}-${crypto.randomUUID()}`);
      renameSync(folder, put);
      return put;
    },
    clear: (put) => rm(put, { recursive: true, force: true, maxRetries: 3 }),
    all: () => standingIn(top),
    left: () => leftIn(top),
  };
};
