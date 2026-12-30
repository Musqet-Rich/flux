import type { FileHandle } from 'node:fs/promises';
import { link, lstat, open, rm, unlink } from 'node:fs/promises';
import { join } from 'node:path';

import { errorCode } from '../error-code.ts';
import { DiskFullError } from '../log/disk-full-error.ts';
import { mustHaveRoom } from '../must-have-room.ts';
import { RepoError } from '../repos/repo-error.ts';
import { syncFolder } from '../sync-folder.ts';
import { freeName } from './free-name.ts';
import type { SharedFolder } from './shared-folder.ts';
import { versionOf } from './version-of.ts';

export interface GivenFile {
  readonly name: string;
  // In the shared folder.
  readonly path: string;
  readonly size: number;
  readonly version: string;
  // For one that nobody could be told of: takes away the copy that was made of it, if there is one.
  readonly undo: () => Promise<void>;
}

const atOnce = 1_048_576;

const noRoom = new Set(['ENOSPC', 'EDQUOT']);
// What a disk says that has no second names for a file.
const noLinks = new Set(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EMLINK']);

const always = (): boolean => true;

// Whether it has as much as it said. Never all of it in memory.
const copy = async (
  from: FileHandle,
  to: FileHandle,
  { size, folder, isWanted }: { size: number; folder: string; isWanted: () => boolean },
): Promise<boolean> => {
  const pieces: AsyncIterable<Buffer> = from.createReadStream({
    autoClose: false,
    start: 0,
    highWaterMark: atOnce,
  });
  let has = 0;
  for await (const piece of pieces) {
    if (!isWanted()) throw new RepoError('Your turn is being ended.');
    has += piece.length;
    // Somebody writes to it, and may never end.
    if (has > size) return false;
    mustHaveRoom(folder, size - has + piece.length);
    await to.appendFile(piece);
  }
  return has === size;
};

// Under the first name that is free. This fails if there is something of that name, so nothing is ever
// written over, also if two agents give the same one at once.
const nameIt = async (part: string, folder: string, given: string, turn = 1): Promise<string> => {
  const name = freeName(given, turn);
  try {
    await link(part, join(folder, name));
    return name;
  } catch (error) {
    const code = errorCode(error) ?? '';
    if (code === 'EEXIST') return nameIt(part, folder, given, turn + 1);
    if (!noLinks.has(code)) throw error;
    throw new RepoError(
      'The disk with the shared files folder cannot give a file its name safely, so Flux puts nothing in there.',
    );
  }
};

const takeAway = async (path: string, inode: bigint): Promise<void> => {
  const stats = await lstat(path, { bigint: true }).catch(() => null);
  if (stats?.ino === inode) await rm(path, { force: true });
};

const into = async (
  { path: folder }: SharedFolder,
  part: string,
  to: FileHandle,
  { from, given, isWanted }: { from: FileHandle; given: string; isWanted: () => boolean },
): Promise<GivenFile | undefined> => {
  const before = await from.stat({ bigint: true });
  const size = Number(before.size);
  mustHaveRoom(folder, size);
  const isWhole = await copy(from, to, { size, folder, isWanted });
  if (!isWhole || versionOf(await from.stat({ bigint: true })) !== versionOf(before))
    return undefined;
  await to.sync();
  const name = await nameIt(part, folder, given);
  await unlink(part);
  syncFolder(folder);
  const stats = await to.stat({ bigint: true });
  const undo = (): Promise<void> => takeAway(join(folder, name), stats.ino);
  return { name, path: name, size, version: versionOf(stats), undo };
};

// Copies an open file into the shared folder. Nothing if it was changed meanwhile. Until it is whole
// and on the disk it has a name that no app is shown, and if anything fails nothing of it stays.
// `isWanted` is asked before each piece, as a large file takes minutes and its turn may be stopped.
export const copyIn = async (
  shared: SharedFolder,
  from: FileHandle,
  given: string,
  isWanted = always,
): Promise<GivenFile | undefined> => {
  shared.ready();
  const part = shared.partPath();
  try {
    const to = await open(part, 'wx', 0o600);
    try {
      return await into(shared, part, to, { from, given, isWanted });
    } finally {
      await to.close();
    }
  } catch (error) {
    const code = errorCode(error);
    if (code === undefined || error instanceof RepoError) throw error;
    if (noRoom.has(code)) throw new DiskFullError(error);
    throw new RepoError('Flux could not copy this file into the shared files folder.');
  } finally {
    await rm(part, { force: true });
  }
};
