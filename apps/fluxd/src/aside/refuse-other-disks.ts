import { lstatSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { StartError } from '../start-error.ts';
import { byHand } from './by-hand.ts';
import { whatStays } from './what-stays.ts';

// A file is only renamed, which works on one disk. Asked before anything is moved.

const refuse = (from: string, to: string, instead: string): void => {
  const disk = statSync(to).dev;
  const paths = [from, ...whatStays.ofBox(from).map((name) => join(from, name))];
  // A link is moved as it is, wherever it leads.
  const other = paths.find((path) => lstatSync(path).dev !== disk);
  if (other === undefined) return;
  throw new StartError(
    `${other} is not on the same disk as ${to}, so fluxd cannot move it there. Nothing was moved. What you can do: ${instead}`,
  );
};

export const refuseOtherDisks: {
  // For the box in a data folder that is to go.
  out: (folder: string) => void;
  // For one that is to come from there.
  in: (from: string, folder: string) => void;
} = {
  out: (folder) => {
    refuse(folder, dirname(folder), byHand(folder));
  },
  in: (from, folder) => {
    refuse(from, folder, `move all that is in ${from} into ${folder} by hand.`);
  },
};
