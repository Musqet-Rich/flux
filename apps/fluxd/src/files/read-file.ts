import type { Requests } from '@flux/protocol';
import { folderFiles } from '@flux/protocol';
import { constants } from 'node:fs';
import { type FileHandle, open } from 'node:fs/promises';

import type { Git } from '../repos/open-git.ts';
import { RepoError } from '../repos/repo-error.ts';
import { ignoredNames } from './ignored-names.ts';
import type { SessionFolder } from './in-folder.ts';
import { inFolder } from './in-folder.ts';

export type FileAsked = Pick<Requests['files.read']['params'], 'path' | 'from'>;
export type FilePart = Requests['files.read']['result'];

const { limits } = folderFiles;

// Not what was put in the place of a file meanwhile: neither a link, nor a pipe that never ends.
const asFile = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

const bytesOf = async (file: FileHandle, from: number, length: number): Promise<Buffer> => {
  const into = Buffer.alloc(length);
  // Less only if the file has ended.
  const { bytesRead } = await file.read(into, 0, length, from);
  return into.subarray(0, bytesRead);
};

const partOf = async (
  file: FileHandle,
  where: SessionFolder,
  { path, from }: FileAsked,
): Promise<FilePart> => {
  const stats = await file.stat({ bigint: true });
  if (!stats.isFile()) throw inFolder.gone();
  await inFolder.mustStillBe(where, path, stats);
  const size = Number(stats.size);
  if (size > limits.file) {
    throw new RepoError('This file is larger than the 20 MB that Flux shows.', 'too_much');
  }
  const length = Math.min(limits.part, Math.max(size - from, 0));
  const data = await bytesOf(file, from, length);
  if (data.length < length) {
    throw new RepoError('This file was changed while Flux read it. Try it again.');
  }
  const version = [stats.ino, stats.size, stats.mtimeNs, stats.ctimeNs]
    .map((one) => one.toString(36))
    .join('-');
  return { data: data.toString('base64url'), size, version };
};

// One part of a file of a session. Rejects if there is no such file in its folder.
export const readFile = async (
  git: Git,
  where: SessionFolder,
  asked: FileAsked,
  until: number,
): Promise<FilePart> => {
  const { parts, path, stats } = await inFolder.locate(where, asked.path);
  if (!stats.isFile()) throw inFolder.gone();
  const names = { folder: where.folder, parts: parts.slice(0, -1), names: parts.slice(-1) };
  if ((await ignoredNames(git, names, until)).size > 0) throw inFolder.gone();
  const file = await open(Buffer.from(path, 'latin1'), asFile);
  try {
    return await partOf(file, where, asked);
  } finally {
    await file.close();
  }
};
