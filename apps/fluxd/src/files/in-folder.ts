import type { BigIntStats } from 'node:fs';
import { lstat, realpath } from 'node:fs/promises';

import type { PathBytes } from '../changes/path-text.ts';
import { pathText } from '../changes/path-text.ts';
import { errorCode } from '../error-code.ts';
import { mustBeThere } from '../repos/must-be-there.ts';
import { RepoError } from '../repos/repo-error.ts';

export interface SessionFolder {
  readonly folder: string;
  // Whether it was made for this session. Then nobody has put a link there on purpose.
  readonly isOwn: boolean;
}

export interface Found {
  // From the folder of the session.
  readonly parts: readonly PathBytes[];
  readonly path: PathBytes;
  readonly stats: BigIntStats;
}

const gone = (): RepoError =>
  new RepoError('This is not in the folder of the session, or no longer.', 'not_found');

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

const step = async ({ parts, path }: Found, part: string): Promise<Found> => {
  const at = async (name: PathBytes): Promise<Found | undefined> => {
    const stats = await lookAt(`${path}/${name}`);
    return stats && { parts: [...parts, name], path: `${path}/${name}`, stats };
  };
  const other = pathText.bytes(part);
  const found =
    (await at(Buffer.from(part).toString('latin1'))) ??
    (other === undefined ? undefined : await at(other));
  if (!found || isGit(found.parts.at(-1) ?? '')) throw gone();
  // Or under another name that this disk takes for the same.
  const git = await lookAt(`${path}/.git`);
  if (git && isSame(git, found.stats)) throw gone();
  return found;
};

const walk = async (from: Found, parts: readonly string[]): Promise<Found> => {
  const [part, ...rest] = parts;
  if (part === undefined) return from;
  // A link is none either, wherever it points.
  if (!from.stats.isDirectory()) throw gone();
  return walk(await step(from, part), rest);
};

// Finds what an app calls by this name, part by part, and goes through no link on the way. What it
// finds can itself be one. Without a name it is the folder of the session. Rejects if there is none.
const locate = async ({ folder, isOwn }: SessionFolder, named?: string): Promise<Found> => {
  await mustBeThere(folder);
  const path = isOwn
    ? Buffer.from(folder).toString('latin1')
    : await realpath(folder, { encoding: 'latin1' });
  const stats = await lookAt(path);
  if (stats?.isDirectory() !== true || (named !== undefined && !pathText.isInside(named))) {
    throw gone();
  }
  return walk({ parts: [], path, stats }, named?.split('/') ?? []);
};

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
  locate: typeof locate;
  mustStillBe: typeof mustStillBe;
} = { gone, isGit, locate, mustStillBe };
