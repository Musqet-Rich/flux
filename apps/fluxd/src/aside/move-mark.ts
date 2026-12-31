import { readFileSync, rmSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';

import { errorCode } from '../error-code.ts';
import { StartError } from '../start-error.ts';
import { syncFolder } from '../sync-folder.ts';
import { writeWhole } from './write-whole.ts';

// The file `moving` in the data folder, which says what is under way there (`moving.ts`).

// Names of folders beside the data folder. First all goes `out`, then what is `in` there comes.
export interface Move {
  readonly out?: string | undefined;
  readonly in?: string | undefined;
  // Where all has gone `out` to already, while the other one comes.
  readonly gone?: string | undefined;
  // The `rcFormat` that the folder has once all is done. It is written before this mark goes. So whoever comes
  // next never finds a folder of which nothing says that a box was in it.
  readonly format?: number | undefined;
}

const pathIn = (folder: string): string => join(folder, 'moving');

const isName = (name: unknown): name is string | undefined =>
  name === undefined ||
  (typeof name === 'string' && name === basename(name) && /\.aside-\d+$/u.test(name));

const isFormat = (format: unknown): format is number | undefined =>
  format === undefined ||
  (typeof format === 'number' && Number.isInteger(format) && format >= 0 && format < 1e9);

const parse = (text: string): Move | undefined => {
  try {
    const data: unknown = JSON.parse(text);
    if (typeof data !== 'object' || data === null) return undefined;
    const out = 'out' in data ? data.out : undefined;
    const back = 'in' in data ? data.in : undefined;
    const gone = 'gone' in data ? data.gone : undefined;
    const format = 'format' in data ? data.format : undefined;
    if (out === undefined && back === undefined && gone === undefined) return undefined;
    if (!isFormat(format)) return undefined;
    return isName(out) && isName(back) && isName(gone)
      ? { out, in: back, gone, format }
      : undefined;
  } catch {
    return undefined;
  }
};

const read = (folder: string): Move | undefined => {
  let text: string;
  try {
    text = readFileSync(pathIn(folder), 'utf8');
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return undefined;
    throw error;
  }
  const move = parse(text);
  if (move !== undefined) return move;
  throw new StartError(
    `${pathIn(folder)} is damaged. It says where the data of this box was being moved to. Look for a folder beside ${folder} whose name ends in .aside- and a number.`,
  );
};

const write = (folder: string, move: Move): void => {
  writeWhole(pathIn(folder), JSON.stringify(move));
};

const remove = (folder: string): void => {
  rmSync(pathIn(folder));
  syncFolder(folder);
};

const isThere = (folder: string): boolean =>
  statSync(pathIn(folder), { throwIfNoEntry: false }) !== undefined;

export const moveMark: {
  pathIn: typeof pathIn;
  isThere: typeof isThere;
  read: typeof read;
  write: typeof write;
  remove: typeof remove;
} = { pathIn, isThere, read, write, remove };
