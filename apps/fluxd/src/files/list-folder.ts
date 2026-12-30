import type { FolderFile } from '@flux/protocol';
import { folderFiles } from '@flux/protocol';
import type { BigIntStats } from 'node:fs';
import { lstat, opendir } from 'node:fs/promises';

import type { PathBytes } from '../changes/path-text.ts';
import { pathText } from '../changes/path-text.ts';
import { inBatches } from '../repos/in-batches.ts';
import type { Git } from '../repos/open-git.ts';
import { ignoredNames } from './ignored-names.ts';
import type { SessionFolder } from './in-folder.ts';
import { inFolder } from './in-folder.ts';

export interface FolderList {
  readonly files: FolderFile[];
  readonly isCut: boolean;
}

interface Named {
  readonly name: PathBytes;
  readonly text: string;
  readonly isFolder: boolean;
}

// Some have hundreds of thousands. All that is looked at is in memory for a moment.
const mostLookedAt = 20_000;
const atOnce = 32;

const namesIn = async (path: PathBytes): Promise<{ names: Named[]; isCut: boolean }> => {
  const names: Named[] = [];
  const folder = await opendir(Buffer.from(path, 'latin1'), { encoding: 'latin1' });
  for await (const entry of folder) {
    if (names.length === mostLookedAt) return { names, isCut: true };
    const { name } = entry;
    if (!inFolder.isGit(name)) {
      names.push({ name, text: pathText.text(name), isFolder: entry.isDirectory() });
    }
  }
  return { names, isCut: false };
};

const byText = (a: string, b: string): number => (a === b ? 0 : a < b ? -1 : 1);

// Folders first, and then as people look for a name, whatever its capitals are.
const inOrder = (a: Named, b: Named): number =>
  Number(b.isFolder) - Number(a.isFolder) ||
  byText(a.text.toLowerCase(), b.text.toLowerCase()) ||
  byText(a.text, b.text);

const typeOf = (stats: BigIntStats): FolderFile['type'] => {
  if (stats.isDirectory()) return 'folder';
  if (stats.isSymbolicLink()) return 'link';
  return stats.isFile() ? 'file' : 'other';
};

// Nothing if it is gone by now.
const rowOf = async (path: PathBytes, { name, text }: Named): Promise<FolderFile[]> => {
  const stats = await lstat(Buffer.from(`${path}/${name}`, 'latin1'), { bigint: true }).catch(
    () => null,
  );
  if (!stats) return [];
  const type = typeOf(stats);
  return [{ name: text, type, ...(type === 'file' && { size: Number(stats.size) }) }];
};

// What is in one folder of a session. Rejects if there is no such folder in it.
export const listFolder = async (
  git: Git,
  where: SessionFolder,
  named: string | undefined,
  until: number,
): Promise<FolderList> => {
  const { parts, path, stats } = await inFolder.locate(where, named);
  if (!stats.isDirectory()) throw inFolder.gone();
  const { names, isCut } = await namesIn(path);
  const asked = { folder: where.folder, parts, names: names.map(({ name }) => name) };
  const ignored = await ignoredNames(git, asked, until);
  const kept = names.filter(({ name }) => !ignored.has(name)).toSorted((a, b) => inOrder(a, b));
  const most = folderFiles.limits.names;
  const rows = await inBatches(kept.slice(0, most), atOnce, (one) => rowOf(path, one));
  await inFolder.mustStillBe(where, named, stats);
  return { files: rows.flat(), isCut: isCut || kept.length > most };
};
