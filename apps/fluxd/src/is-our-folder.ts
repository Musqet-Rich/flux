import { ids } from '@flux/protocol';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { errorCode } from './error-code.ts';

// Whether a folder is the data folder of a box, or empty enough to become one. Only looks.

// What a system or its file manager leaves in any folder.
const ofTheSystem = new Set([
  '.DS_Store',
  '.Spotlight-V100',
  '.TemporaryItems',
  '.Trashes',
  '.fseventsd',
  '.localized',
  'lost+found',
]);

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

// A first start that was cut off leaves these, whole or not.
const leftovers = new Map<string, (file: Buffer | 'gone' | undefined) => boolean>([
  ['fluxd.lock', () => true],
  ['fluxd.lock-journal', () => true],
  ['members.db-journal', () => true],
  ['members.db', (file) => file === 'gone' || file?.length === 0],
  // Perhaps not written to the end, but it begins like one.
  [
    'key.new',
    (file) =>
      file === 'gone' ||
      (file !== undefined && keyStart.startsWith(file.toString('latin1', 0, keyStart.length))),
  ],
]);

export const isOurFolder = (path: string): boolean => {
  const names = readdirSync(path).filter((name) => !ofTheSystem.has(name));
  const read = (name: string): ReturnType<typeof content> => content(join(path, name));
  if (isKey(read('key')) || isList(read('members.db'))) return true;
  return names.every((name) => leftovers.get(name)?.(read(name)) ?? false);
};
