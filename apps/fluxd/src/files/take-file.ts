import { attachmentLimits } from '@flux/protocol';
import type { BigIntStats } from 'node:fs';
import { constants } from 'node:fs';
import type { FileHandle } from 'node:fs/promises';
import { open, realpath, stat } from 'node:fs/promises';
import { basename, relative, resolve, sep } from 'node:path';

import { errorCode } from '../error-code.ts';
import { RepoError } from '../repos/repo-error.ts';
import type { SessionFolder } from './in-folder.ts';
import { inFolder } from './in-folder.ts';
import { saysSecrets } from './says-secrets.ts';

export interface TakenFile {
  // As the agent called it.
  readonly name: string;
  readonly bytes: Buffer;
}

// Neither a link that was put in its place meanwhile, nor a pipe that never ends.
const asFile = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

const why = {
  gone: () =>
    new RepoError(
      'There is no file at this path. Give its full path, or one from the folder that you work in.',
      'not_found',
    ),
  outside: () =>
    new RepoError(
      'This file is outside the folder of this session and the folder for temporary files. Copy it into one of them first, if the person is to have it.',
      'not_found',
    ),
  // With no word of a copy, or the agent would take it round this.
  kept: () =>
    new RepoError(
      'This is what git or Flux keeps for itself, and it can hold passwords or keys, so Flux does not send it.',
      'not_found',
    ),
  folder: () =>
    new RepoError('This is a folder. Give one file at a time, or pack the folder into one file.'),
  other: () =>
    new RepoError('This is no file that can be copied, but a pipe, a socket or a device.'),
  large: () =>
    new RepoError('This file is larger than the 20 MB that Flux can give the person.', 'too_much'),
  secrets: () =>
    new RepoError(
      'The name of this file, or of its folder, says that it holds passwords or keys, so Flux does not send it. Tell the person where it is.',
    ),
  hidden: () =>
    new RepoError(
      'Outside a repo, Flux sends nothing whose name, or whose folder, begins with a dot, nothing from node_modules, and nothing from the private folders of the person. Tell the person where it is.',
    ),
  shut: () => new RepoError('Flux may not read this file: it is shut for it.'),
  unread: () => new RepoError('Flux could not read this file from the disk.'),
  changed: () => new RepoError('This file was changed while Flux read it. Try it again.'),
};

const none = new Set(['ENOENT', 'ENOTDIR', 'ELOOP', 'ENAMETOOLONG', 'ENXIO', 'EINVAL']);
const shut = new Set(['EACCES', 'EPERM']);

const orWhy = async <T>(step: Promise<T>): Promise<T> => {
  try {
    return await step;
  } catch (error) {
    const code = errorCode(error);
    if (error instanceof RepoError || code === undefined) throw error;
    if (none.has(code)) throw why.gone();
    throw shut.has(code) ? why.shut() : why.unread();
  }
};

const isIn = (path: string, folder: string): boolean => path.startsWith(folder + sep);

const realOf = (path: string): Promise<string | null> => realpath(path).catch(() => null);

interface Place {
  readonly where: SessionFolder;
  // The way from there to the file.
  readonly named: string;
}

// By its real path. The key of this box and its log are in the data folder of fluxd, which can be
// inside the folder of a session, and a worktree is in there.
const placeOf = async (
  where: SessionFolder,
  temps: readonly string[],
  real: string,
): Promise<Place> => {
  const [own, data, ...others] = await Promise.all(
    [where.folder, where.data, ...temps].map((one) => realOf(one)),
  );
  const isOf = (place: string | null | undefined): place is string =>
    typeof place === 'string' && isIn(real, place);
  if (isOf(own) && (where.isOwn || !isOf(data))) return { where, named: relative(own, real) };
  if (isOf(data)) throw why.kept();
  const temp = others.find((place) => isOf(place));
  if (!isOf(temp)) throw why.outside();
  return { where: { ...where, folder: temp, isOwn: false }, named: relative(temp, real) };
};

// What an app is not shown in a folder is not sent from it either (3-security).
const mustBeShown = async ({ where, named }: Place): Promise<void> => {
  try {
    await inFolder.locate(where, named);
  } catch (error) {
    throw error instanceof RepoError && error.code === 'not_found' ? why.hidden() : error;
  }
};

// A folder above it may have become a link since.
const mustStillBe = async ({ where, named }: Place, stats: BigIntStats): Promise<void> => {
  try {
    await inFolder.mustStillBe(where, named, stats);
  } catch (error) {
    throw error instanceof RepoError ? why.changed() : error;
  }
};

const mustBeFile = (stats: BigIntStats): void => {
  if (stats.isDirectory()) throw why.folder();
  if (!stats.isFile()) throw why.other();
  if (stats.size > attachmentLimits.file) throw why.large();
};

const bytesOf = async (file: FileHandle, size: number): Promise<Buffer> => {
  const bytes = Buffer.alloc(size);
  const { bytesRead } = await file.read(bytes, 0, size, 0);
  if (bytesRead < size) throw why.changed();
  return bytes;
};

const take = async (
  where: SessionFolder,
  temps: readonly string[],
  given: string,
): Promise<TakenFile> => {
  if (given.includes('\0')) throw why.gone();
  const path = resolve(where.folder, given);
  if (saysSecrets(path)) throw why.secrets();
  const real = await realpath(path);
  const place = await placeOf(where, temps, real);
  // What git keeps for itself can have a password in it.
  if (real.split(sep).some((part) => inFolder.isGit(part))) throw why.kept();
  if (saysSecrets(real)) throw why.secrets();
  await mustBeShown(place);
  mustBeFile(await stat(real, { bigint: true }));
  const file = await open(real, asFile);
  try {
    const stats = await file.stat({ bigint: true });
    mustBeFile(stats);
    await mustStillBe(place, stats);
    return { name: basename(path), bytes: await bytesOf(file, Number(stats.size)) };
  } finally {
    await file.close();
  }
};

// The file that the agent of a session means by this path, as it is now: one in the folder of the
// session, or among the temporary files, that an app would be shown there. Links are followed, as agents make them, and count as what
// they lead to. Rejects with RepoError, in words for the agent.
export const takeFile = (
  where: SessionFolder,
  temps: readonly string[],
  given: string,
): Promise<TakenFile> => orWhy(take(where, temps, given));
