import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';

import { writeWhole } from '../aside/write-whole.ts';
import { serviceFile } from '../service/service-file.ts';
import type { Places } from './places-in.ts';

// What an installation made, for whoever takes it away again: a line for each, first what it is and then
// its path. It is there before the first of them is made. That something is in it does not say that it is
// still ours, nor that it is there.

const head = 'fluxd-install-list 1';

// The lines, or nothing if there is no such list.
const read = (file: string): readonly string[] | undefined => {
  if (lstatSync(file, { throwIfNoEntry: false })?.isFile() !== true) return undefined;
  const [first, ...lines] = readFileSync(file, 'utf8').split('\n');
  return first === head ? lines.filter((line) => line !== '') : undefined;
};

export interface ToList {
  readonly places: Places;
  // The folders that this installation makes.
  readonly made: readonly string[];
  // Where the service will have its file, if there can be one.
  readonly home: string;
  readonly hasService: boolean;
  // The starter that it puts there.
  readonly starter: Buffer;
}

// What an installation that was cut off had made stays in it.
const write = ({ places, made, home, hasService, starter }: ToList): void => {
  const lines = [
    ...(read(places.list) ?? []),
    ...[...made, places.program].map((folder) => `folder ${folder}`),
    `file ${places.starter}`,
    // Updates never replace it, and the version that it came with goes in time.
    `starter ${createHash('sha256').update(starter).digest('hex')}`,
    `link ${places.link}`,
    ...(hasService ? [`service ${serviceFile.pathIn(home)}`] : []),
  ];
  writeWhole(places.list, [head, ...new Set(lines)].map((line) => `${line}\n`).join(''));
};

export const installList: { read: typeof read; write: typeof write } = { read, write };
