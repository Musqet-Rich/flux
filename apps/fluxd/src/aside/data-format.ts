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

// Of a folder without a box, which a start wrote the number into and nothing more. Nothing if there is none.
const left = (folder: string): number | undefined => {
  if (whatStays.hasBox(folder)) return undefined;
  const text = textIn(folder);
  return text !== undefined && /^\d{1,9}\n$/u.test(text) ? Number(text) : undefined;
};

// Whatever else has that name is somebody's.
const refuseOther = (folder: string): void => {
  const text = textIn(folder);
  if (text === undefined || /^\d{1,9}\n?$/u.test(text)) return;
  throw new StartError(
    `${pathIn(folder)} is not a file that fluxd wrote. Nothing was moved. Move it to another place and try again.`,
  );
};

// For a folder without a box, to which one comes from the other folder. If it brings a number of its own, the
// one here says nothing.
const makeWay = (folder: string, from: string): void => {
  if (textIn(from) === undefined || textIn(folder) === undefined) return;
  refuseOther(folder);
  rmSync(pathIn(folder));
};

export const dataFormat: {
  read: typeof read;
  left: typeof left;
  write: typeof write;
  refuseOther: typeof refuseOther;
  makeWay: typeof makeWay;
} = { read, left, write, refuseOther, makeWay };
