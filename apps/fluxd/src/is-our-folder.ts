import { ids } from '@flux/protocol';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { asideFolders } from './aside/aside-folders.ts';
import { whatStays } from './aside/what-stays.ts';
import { errorCode } from './error-code.ts';
import { installedMark } from './installed-mark.ts';
import { outputFile } from './service/output-file.ts';

// Whether a folder is the data folder of a box, or empty enough to become one. Only looks.

// `undefined` if it is not a file that can be read, `gone` if it is no more.
const content = (path: string): Buffer | 'gone' | undefined => {
  try {
    return readFileSync(path);
  } catch (error) {
    return errorCode(error) === 'ENOENT' ? 'gone' : undefined;
  }
};

const keyStart = '{"id":"';
const isKey = (file: Buffer | string | undefined): boolean => {
  const text = file?.toString('latin1') ?? '';
  const id = text.slice(keyStart.length, keyStart.length + 22);
  return text.startsWith(keyStart) && ids.isMember(id);
};

// The name that `members-file.ts` puts into the head of its file.
const isList = (file: Buffer | string | undefined): boolean =>
  typeof file === 'object' &&
  file.toString('latin1', 0, 15) === 'SQLite format 3' &&
  file.toString('latin1', 68, 72) === 'FLXM';

const isNumber = (file: Buffer | undefined): boolean => /^\d{1,9}\n?$/u.test(String(file));

// A first start that was cut off leaves these, whole or not.
const leftovers = new Map<string, (file: Buffer | 'gone' | undefined) => boolean>([
  ['fluxd.lock', () => true],
  ['fluxd.lock-journal', () => true],
  ['members.db-journal', () => true],
  ['members.db', (file) => file === 'gone' || file?.length === 0],
  ['data-format', (file) => file === 'gone' || isNumber(file)],
  ['data-format.new', (file) => file === 'gone' || file?.length === 0 || isNumber(file)],
  ['moving.new', () => true],
  // The starter opens the first before there is a fluxd.
  [outputFile.name, () => true],
  [outputFile.beforeName, () => true],
  ...installedMark.names.map((name) => [name, () => true] as const),
  // Perhaps not written to the end, but it begins like one.
  [
    'key.new',
    (file) =>
      file === 'gone' ||
      (file !== undefined && keyStart.startsWith(file.toString('latin1', 0, keyStart.length))),
  ],
]);

export const isOurFolder = (path: string): boolean => {
  const names = readdirSync(path).filter((name) => !whatStays.isOfTheSystem(name));
  const read = (name: string): ReturnType<typeof content> => content(join(path, name));
  if (isKey(read('key')) || isList(read('members.db'))) return true;
  // The worktrees and the shared files stay when a box is set aside, and a new one begins beside them.
  const isKept = (name: string): boolean =>
    whatStays.isKept(path, name) ||
    // A link says little by itself, so there has to be a box that was set aside from here.
    (whatStays.isKeptLink(path, name) && asideFolders.all(path).length > 0);
  return names.every((name) => isKept(name) || (leftovers.get(name)?.(read(name)) ?? false));
};
