import type { Requests } from '@flux/protocol';
import { folderFiles } from '@flux/protocol';
import { constants } from 'node:fs';
import { type FileHandle, open } from 'node:fs/promises';

import type { Git } from '../repos/open-git.ts';
import { RepoError } from '../repos/repo-error.ts';
import type { SessionFolder } from './in-folder.ts';
import { inFolder } from './in-folder.ts';
import { mustBeShown } from './must-be-shown.ts';
import { versionOf } from './version-of.ts';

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
  if (!where.isShared && size > limits.file) {
    throw new RepoError('This file is larger than the 20 MB that Flux shows.', 'too_much');
  }
  const length = Math.min(limits.part, Math.max(size - from, 0));
  const data = await bytesOf(file, from, length);
  if (data.length < length) {
    throw new RepoError('This file was changed while Flux read it. Try it again.');
  }
  return { data: data.toString('base64url'), size, version: versionOf(stats) };
};

// One part of a file in the folder of a session, or in the shared one. Rejects if there is none there.
export const readFile = async (
  git: Git,
  where: SessionFolder,
  asked: FileAsked,
  until: number,
): Promise<FilePart> => {
  const found = await inFolder.locate(where, asked.path);
  if (!found.stats.isFile()) throw inFolder.gone();
  // In the shared folder nothing but a repo in there has any say.
  if (!where.isShared || found.inRepo) await mustBeShown(git, where.folder, found, until);
  const file = await open(Buffer.from(found.path, 'latin1'), asFile);
  try {
    return await partOf(file, where, asked);
  } finally {
    await file.close();
  }
};
