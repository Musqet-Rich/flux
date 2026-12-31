import { lstatSync } from 'node:fs';

// Whether anything has this path, also a link that leads nowhere.
export const isThere = (path: string): boolean =>
  lstatSync(path, { throwIfNoEntry: false }) !== undefined;
