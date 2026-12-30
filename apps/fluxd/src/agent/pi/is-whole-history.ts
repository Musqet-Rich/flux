import { readFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { isMissing } from '../is-missing.ts';
import { parseJson } from '../parse-json.ts';
import { record } from '../record.ts';
import { headerOfHistory } from './header-of-history.ts';

const linesOf = async (path: string): Promise<readonly string[]> =>
  (await readFile(path, 'utf8')).split('\n');

const idIn = (line: string): string | undefined => {
  const { id } = record(parseJson(line));
  return typeof id === 'string' ? id : undefined;
};

const lastIdIn = async (path: string): Promise<string | undefined> => {
  try {
    const last = (await linesOf(path)).findLast((line) => idIn(line) !== undefined);
    return last === undefined ? undefined : idIn(last);
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw error;
  }
};

// Pi copies a history entry by entry into the file that it then goes on with. If it is killed at that,
// or the disk is full, a part of it stays there and looks like any other. So a copy counts only if it
// has the last entry of the one it was made of.
export const isWholeHistory = async (path: string): Promise<boolean> => {
  const { type, parentSession: from } = await headerOfHistory(path);
  if (type !== 'session') return false;
  if (typeof from !== 'string') return true;
  const last = await lastIdIn(join(dirname(path), basename(from)));
  if (last === undefined) return true;
  return (await linesOf(path)).some((line) => line.includes(last) && idIn(line) === last);
};
