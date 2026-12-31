import { lstatSync, readdirSync } from 'node:fs';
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

// The boxes that were set aside from this data folder, the last one first.
const all = (folder: string): AsideFolder[] =>
  named(folder)
    .filter(({ path }) => {
      const found = lstatSync(path);
      return found.isDirectory() && !isOfAnotherUser(found) && whatStays.hasBox(path);
    })
    .toSorted((one, other) => other.number - one.number);

// The name for the next one. Always the highest number, so the last one is known by it.
const next = (folder: string): string => {
  const last = Math.max(0, ...named(folder).map(({ number }) => number));
  return `${basename(folder)}.aside-${String(last + 1)}`;
};

export const asideFolders: { all: typeof all; next: typeof next } = { all, next };
