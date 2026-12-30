import type { BigIntStats } from 'node:fs';
import { constants } from 'node:fs';
import type { FileHandle } from 'node:fs/promises';
import { open, realpath, stat } from 'node:fs/promises';
import { basename, resolve, sep } from 'node:path';

import { copyIn, type GivenFile } from './copy-in.ts';
import { givenPlace, type Place, type TakingFrom } from './given-place.ts';
import { inFolder } from './in-folder.ts';
import { saysSecrets } from './says-secrets.ts';
import { versionOf } from './version-of.ts';
import { whyNotGiven as why } from './why-not-given.ts';

const nothing = (): Promise<void> => Promise.resolve();

// Neither a link that was put in its place meanwhile, nor a pipe that never ends.
const asFile = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

const mustBeFile = (stats: BigIntStats): void => {
  if (stats.isDirectory()) throw why.folder();
  if (!stats.isFile()) throw why.other();
};

// One that is in the shared folder already is only pointed at.
const give = async (
  { shared, isWanted }: TakingFrom,
  { where, named }: Place,
  { file, given }: { file: FileHandle; given: string },
): Promise<GivenFile> => {
  const stats = await file.stat({ bigint: true });
  mustBeFile(stats);
  await givenPlace.mustStillBe({ where, named }, stats);
  if (where.isShared) {
    const size = Number(stats.size);
    return { name: basename(named), path: named, size, version: versionOf(stats), undo: nothing };
  }
  const copied = await copyIn(shared, file, basename(given), isWanted);
  if (!copied) throw why.changed();
  return copied;
};

const take = async (from: TakingFrom, given: string): Promise<GivenFile> => {
  if (given.includes('\0')) throw why.gone();
  const path = resolve(from.where.folder, given);
  if (saysSecrets(path)) throw why.secrets();
  const real = await realpath(path);
  const place = await givenPlace.of(from, real);
  // What git keeps for itself can have a password in it.
  if (real.split(sep).some((part) => inFolder.isGit(part))) throw why.kept();
  if (saysSecrets(real)) throw why.secrets();
  await givenPlace.mustBeSeen(from, place);
  mustBeFile(await stat(real, { bigint: true }));
  const file = await open(real, asFile);
  try {
    return await give(from, place, { file, given: path });
  } finally {
    await file.close();
  }
};

// Has the file that the agent of a session means by this path in the shared folder, as it is now: one
// in the folder of the session, among the temporary files or in the shared folder, that an app would be
// shown there. Links are followed, as agents make them, and count as what they lead to. Rejects with
// RepoError, in words for the agent, and with DiskFullError.
export const takeFile = (from: TakingFrom, given: string): Promise<GivenFile> =>
  why.orWhy(take(from, given));
