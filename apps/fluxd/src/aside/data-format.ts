import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { errorCode } from '../error-code.ts';
import { StartError } from '../start-error.ts';
import { whatStays } from './what-stays.ts';
import { writeWhole } from './write-whole.ts';

// The `rcFormat` that the data in a folder was written with. It is written before anything else of a
// box, so data without it is from before there was such a file, which was format 1.

const pathIn = (folder: string): string => join(folder, 'data-format');

const textIn = (folder: string): string | undefined => {
  try {
    return readFileSync(pathIn(folder), 'utf8');
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return undefined;
    throw error;
  }
};

// Nothing if there is no box in the folder.
const read = (folder: string): number | undefined => {
  if (!whatStays.hasBox(folder)) return undefined;
  const text = textIn(folder);
  if (text === undefined) return 1;
  if (/^\d{1,9}\n$/u.test(text)) return Number(text);
  throw new StartError(
    `${pathIn(folder)} does not say which format the data in this folder has. Put it back from a backup.`,
  );
};

const write = (folder: string, format: number): void => {
  const text = `${String(format)}\n`;
  if (textIn(folder) !== text) writeWhole(pathIn(folder), text);
};

// For a folder without a box, where a number says nothing. Whatever else has that name is somebody's.
const remove = (folder: string): void => {
  const text = textIn(folder);
  if (text === undefined) return;
  if (!/^\d{1,9}\n?$/u.test(text)) {
    throw new StartError(
      `${pathIn(folder)} is not a file that fluxd wrote. Nothing was moved. Move it to another place and try again.`,
    );
  }
  rmSync(pathIn(folder));
};

export const dataFormat: { read: typeof read; write: typeof write; remove: typeof remove } = {
  read,
  write,
  remove,
};
