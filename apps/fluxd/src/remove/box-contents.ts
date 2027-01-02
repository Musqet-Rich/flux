import { lstatSync, readdirSync, type Stats } from 'node:fs';
import { join } from 'node:path';

import { whatStays } from '../aside/what-stays.ts';
import { installedMark } from '../installed-mark.ts';
import { outputFile } from '../service/output-file.ts';
import { disks } from './disks.ts';
import { treeOf } from './tree-of.ts';

// What fluxd writes right into a data folder, by name. Nothing else there is ever deleted, as a person may
// have put something beside it. `box-contents.test.ts` holds a box that has run against this.

const single = new Set([
  'key',
  'address-key',
  'data-format',
  'last-awake',
  'updating',
  'moving',
  'terminal.sock',
  'fluxd.lock',
  'fluxd.lock-journal',
  outputFile.name,
  outputFile.beforeName,
  ...installedMark.names,
]);

const folders = new Set(['accounts', 'attachments', 'notes', 'pi', 'starting']);

// With the files that SQLite has beside it, and what was damaged or not written to its end.
const database =
  /^(?:members|log|details|search|push)(?:\.damaged)?\.db(?:\.new|\.damaged-\d+)?(?:-wal|-shm|-journal)?$/u;

const isOwn = (name: string, found: Stats): boolean => {
  if (found.isDirectory()) return folders.has(name);
  // Wherever a link leads, a person made it.
  if (found.isSymbolicLink()) return false;
  return single.has(name.replace(/\.new$/u, '')) || database.test(name);
};

export interface BoxContents {
  // The names of what is fluxd's own.
  readonly own: readonly string[];
  // The paths of what is not. The folders of the worktrees and of the shared files are in neither, if they are
  // folders and this is a data folder.
  readonly foreign: readonly string[];
  // Where another disk is mounted, at one of fluxd's names or somewhere in them. It is never gone into.
  readonly disks: readonly string[];
}

// What is in a data folder, or in one that a box was set aside in. Only looks.
export const boxContents = (folder: string, isData: boolean): BoxContents => {
  const disk = disks.of(folder);
  const {
    own = [],
    foreign = [],
    kept = [],
  } = Object.groupBy(
    readdirSync(folder).filter((name) => !whatStays.isOfTheSystem(name)),
    (name) => {
      if (isData && whatStays.isKept(folder, name)) return 'kept';
      return isOwn(name, lstatSync(join(folder, name))) ? 'own' : 'foreign';
    },
  );
  const paths = (names: readonly string[]): string[] => names.map((name) => join(folder, name));
  return {
    own,
    foreign: paths(foreign),
    disks: [
      ...paths(own).flatMap((path) => treeOf(path, disk).disks),
      ...paths(kept).filter((path) => disks.of(path) !== disk),
    ],
  };
};
