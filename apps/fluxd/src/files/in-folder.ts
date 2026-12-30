import type { BigIntStats } from 'node:fs';
import { lstat, realpath, stat } from 'node:fs/promises';
import { basename } from 'node:path';

import type { PathBytes } from '../changes/path-text.ts';
import { pathText } from '../changes/path-text.ts';
import { errorCode } from '../error-code.ts';
import { mustBeThere } from '../repos/must-be-there.ts';
import { RepoError } from '../repos/repo-error.ts';
import { cannotTell } from './cannot-tell.ts';
import { shownNames } from './shown-names.ts';

export interface SessionFolder {
  readonly folder: string;
  // Whether it was made for this session. Then nobody has put a link there on purpose.
  readonly isOwn: boolean;
  // The one in the data folder that all sessions share.
  readonly isShared?: true;
  // Where fluxd keeps the key of this box and its log.
  readonly data: string;
  readonly home: string;
  // The folder that holds the repos. It counts as none itself, as in the search for them.
  readonly top: string;
}

export interface Found {
  // From the folder of the session.
  readonly parts: readonly PathBytes[];
  readonly path: PathBytes;
  readonly stats: BigIntStats;
  // After how many of its parts the way to it comes into a repo of its own.
  readonly repos: readonly number[];
  // The data folder of fluxd, which nobody gets into from a folder around it. A session without a repo
  // is in the home folder, and so around it.
  readonly data: BigIntStats | null;
  // Whether a repo says what is left out here: one that this is in, or is itself.
  readonly inRepo: boolean;
  readonly home: PathBytes;
}

const gone = (): RepoError =>
  new RepoError('This is not in that folder, or no longer.', 'not_found');

const none = new Set(['ENOENT', 'ENOTDIR', 'ENAMETOOLONG']);

const lookAt = async (path: PathBytes): Promise<BigIntStats | undefined> => {
  try {
    return await lstat(Buffer.from(path, 'latin1'), { bigint: true });
  } catch (error) {
    if (none.has(errorCode(error) ?? '')) return undefined;
    throw error;
  }
};

const isSame = (one: BigIntStats, other: BigIntStats): boolean =>
  one.dev === other.dev && one.ino === other.ino;

// What git keeps there for itself: there are passwords in it. Some disks take it in any capitals.
const isGit = (name: PathBytes): boolean => name.toLowerCase() === '.git';

const step = async (from: Found, part: string): Promise<Found> => {
  const { parts, path, repos, data, inRepo, home } = from;
  const git = await lookAt(`${path}/.git`);
  const at = async (name: PathBytes): Promise<Found | undefined> => {
    const own = `${path}/${name}`;
    const stats = await lookAt(own);
    if (!stats) return undefined;
    const known = git && parts.length > 0 ? [...repos, parts.length] : repos;
    const isRepo = inRepo || (stats.isDirectory() && (await lookAt(`${own}/.git`)) !== undefined);
    return { ...from, parts: [...parts, name], path: own, stats, repos: known, inRepo: isRepo };
  };
  const other = pathText.bytes(part);
  const found =
    (await at(Buffer.from(part).toString('latin1'))) ??
    (other === undefined ? undefined : await at(other));
  const name = found?.parts.at(-1) ?? '';
  if (!found || isGit(name)) throw gone();
  // Or under another name that this disk takes for the same.
  if (git && isSame(git, found.stats)) throw gone();
  if (data && isSame(data, found.stats)) throw gone();
  // Nobody gets through a link, so where it leads is not looked at.
  const isShown = found.stats.isSymbolicLink() ? shownNames.isShown : shownNames.isShownAs;
  if (!inRepo && !(await isShown(path, name, home))) throw gone();
  return found;
};

const walk = async (from: Found, parts: readonly string[]): Promise<Found> => {
  const [part, ...rest] = parts;
  if (part === undefined) return from;
  // A link is none either, wherever it points.
  if (!from.stats.isDirectory()) throw gone();
  return walk(await step(from, part), rest);
};

const realOf = (path: string): Promise<PathBytes | null> =>
  realpath(path, { encoding: 'latin1' }).catch(() => null);

// In the folder that all sessions share. Nobody but fluxd says where that is, so it is not looked for
// in the places that are passed over, but it can be no link. For the rest it is one outside any repo.
const locateShared = async (where: SessionFolder, named?: string): Promise<Found> => {
  const [data, home] = await Promise.all([where.data, where.home].map((one) => realOf(one)));
  const name = Buffer.from(basename(where.folder)).toString('latin1');
  const path = `${data ?? ''}/${name}`;
  const stats = await lookAt(path);
  if (stats?.isDirectory() !== true || (named !== undefined && !pathText.isInside(named))) {
    throw gone();
  }
  const from = { parts: [], path, stats, repos: [], data: null, inRepo: false, home: home ?? '/' };
  return walk(from, named?.split('/') ?? []);
};

const locateOfSession = async (where: SessionFolder, named?: string): Promise<Found> => {
  const { folder, isOwn } = where;
  await mustBeThere(folder);
  const path = isOwn
    ? Buffer.from(folder).toString('latin1')
    : await realpath(folder, { encoding: 'latin1' });
  const [data, home, top] = await Promise.all(
    [where.data, where.home, where.top].map((one) => realOf(one)),
  );
  // Somebody can open a session in there.
  if (!isOwn && typeof data === 'string' && `${path}/`.startsWith(`${data}/`)) throw gone();
  const real = home ?? '/';
  const isRepo = path !== home && path !== top && (await lookAt(`${path}/.git`)) !== undefined;
  const inRepo = isOwn || isRepo;
  if (!inRepo && !shownNames.isInShown(path, real)) throw gone();
  const stats = await lookAt(path);
  if (stats?.isDirectory() !== true || (named !== undefined && !pathText.isInside(named))) {
    throw gone();
  }
  // Each is a worktree, so it has lost its repo.
  if (isOwn && !isRepo) throw cannotTell();
  const kept = await stat(where.data, { bigint: true }).catch(() => null);
  const from = { parts: [], path, stats, repos: [], data: kept, inRepo, home: real };
  return walk(from, named?.split('/') ?? []);
};

// Finds what an app calls by this name, part by part, and goes through no link on the way. What it
// finds can itself be one. Without a name it is the whole folder. Rejects if there is none.
const locate = (where: SessionFolder, named?: string): Promise<Found> =>
  where.isShared ? locateShared(where, named) : locateOfSession(where, named);

// The agent may have put a link into the way since. So once a file is open, or a folder was read, it
// has to be what is found there without going through any.
const mustStillBe = async (
  where: SessionFolder,
  named: string | undefined,
  stats: BigIntStats,
): Promise<void> => {
  const again = await locate(where, named);
  if (!isSame(again.stats, stats)) throw gone();
};

export const inFolder: {
  gone: typeof gone;
  isGit: typeof isGit;
  isSame: typeof isSame;
  locate: typeof locate;
  mustStillBe: typeof mustStillBe;
} = { gone, isGit, isSame, locate, mustStillBe };
