import { existsSync, lstatSync, readdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { isOfAnotherUser } from '../is-of-another-user.ts';
import { whatStays } from './what-stays.ts';

export interface AsideFolder {
  readonly name: string;
  readonly path: string;
  readonly number: number;
}

const numberOf = (folder: string, name: string): number | undefined => {
  const start = `${basename(folder)}.aside-`;
  const text = name.startsWith(start) ? name.slice(start.length) : '';
  return /^[1-9]\d{0,8}$/u.test(text) ? Number(text) : undefined;
};

const named = (folder: string): AsideFolder[] =>
  readdirSync(dirname(folder)).flatMap((name) => {
    const number = numberOf(folder, name);
    return number === undefined ? [] : [{ name, path: join(dirname(folder), name), number }];
  });

const own = (folder: string): AsideFolder[] =>
  named(folder).filter(({ path }) => {
    const found = lstatSync(path);
    return found.isDirectory() && !isOfAnotherUser(found);
  });

// The boxes that were set aside from this data folder, the last one first.
const all = (folder: string): AsideFolder[] =>
  own(folder)
    .filter(({ path }) => whatStays.hasBox(path))
    .toSorted((one, other) => other.number - one.number);

// Those that a move or a deletion was cut off in, with no box in them any more. Each of these has this file.
const emptied = (folder: string): string[] =>
  own(folder)
    .map(({ path }) => path)
    .filter((path) => !whatStays.hasBox(path) && existsSync(join(path, 'fluxd.lock')));

// The name for the next one. Always the highest number, so the last one is known by it.
const next = (folder: string): string => {
  const last = Math.max(0, ...named(folder).map(({ number }) => number));
  return `${basename(folder)}.aside-${String(last + 1)}`;
};

export const asideFolders: { all: typeof all; emptied: typeof emptied; next: typeof next } = {
  all,
  emptied,
  next,
};
