import type { FolderFile } from '@flux/protocol';
import type { BigIntStats } from 'node:fs';
import { lstat } from 'node:fs/promises';

import { inBatches } from '../repos/in-batches.ts';
import type { Git } from '../repos/open-git.ts';
import type { Named } from './first-of.ts';
import { firstOf } from './first-of.ts';
import { ignoredNames } from './ignored-names.ts';
import type { Found, SessionFolder } from './in-folder.ts';
import { inFolder } from './in-folder.ts';
import { mustBeShown } from './must-be-shown.ts';
import { namesIn } from './names-in.ts';

export interface FolderList {
  readonly files: FolderFile[];
  readonly isCut: boolean;
}

const atOnce = 32;

const typeOf = (stats: BigIntStats): FolderFile['type'] => {
  if (stats.isDirectory()) return 'folder';
  if (stats.isSymbolicLink()) return 'link';
  return stats.isFile() ? 'file' : 'other';
};

// Nothing if it is gone by now, or nobody gets into it.
const rowOf = async ({ path, data }: Found, { name, text }: Named): Promise<FolderFile[]> => {
  const stats = await lstat(Buffer.from(`${path}/${name}`, 'latin1'), { bigint: true }).catch(
    () => null,
  );
  if (!stats || (data && inFolder.isSame(data, stats))) return [];
  const type = typeOf(stats);
  return [{ name: text, type, ...(type === 'file' && { size: Number(stats.size) }) }];
};

// What is in one folder of a session, or of the shared one. Rejects if there is no such folder in it.
export const listFolder = async (
  git: Git,
  where: SessionFolder,
  named: string | undefined,
  until: number,
): Promise<FolderList> => {
  const found = await inFolder.locate(where, named);
  const { parts, stats } = found;
  if (!stats.isDirectory()) throw inFolder.gone();
  const { names, isCut } = await namesIn(found);
  const asked = { folder: where.folder, parts, names: names.map(({ name }) => name) };
  // In the shared folder nothing but a repo in there has any say.
  const [ignored] = await Promise.all(
    !where.isShared || found.inRepo
      ? [ignoredNames(git, asked, until), mustBeShown(git, where.folder, found, until)]
      : [Promise.resolve(new Set<string>())],
  );
  const { first, isCut: isMore } = firstOf(names, ignored);
  const rows = await inBatches(first, atOnce, (one) => rowOf(found, one));
  await inFolder.mustStillBe(where, named, stats);
  return { files: rows.flat(), isCut: isCut || isMore };
};
