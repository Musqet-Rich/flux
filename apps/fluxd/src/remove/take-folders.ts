import { lstatSync, readdirSync, rmdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { whatStays } from '../aside/what-stays.ts';
import type { Places } from '../install/places-in.ts';
import { lockPattern } from '../update/lock-pattern.ts';

const namesIn = (folder: string): string[] | undefined =>
  lstatSync(folder, { throwIfNoEntry: false })?.isDirectory() === true
    ? readdirSync(folder)
    : undefined;

// Of our own folders only: what a system put there keeps none of them.
const takeEmpty = (folder: string, isOwn: boolean): void => {
  const names = namesIn(folder);
  if (names === undefined) return;
  if (isOwn && names.every((name) => whatStays.isOfTheSystem(name))) {
    for (const name of names) rmSync(join(folder, name), { recursive: true, force: true });
  }
  if ((namesIn(folder) ?? []).length === 0) rmdirSync(folder);
};

// Takes away the folders of the list that are empty by now, the inner ones first. `letGo` is called when
// nothing but the lock is left in the folder of the program. Gives the empty ones that are not in the list:
// an installation that was cut off before it had one may have made them, or the person.
export const takeFolders = (
  { program, versions, list, folders }: Places,
  lines: readonly string[],
  letGo: () => void,
): string[] => {
  takeEmpty(versions, true);
  // As long as something is in there, the list says for the next installation whose it is.
  const isLast = readdirSync(program).every(
    (name) =>
      join(program, name) === list || lockPattern.test(name) || whatStays.isOfTheSystem(name),
  );
  if (isLast) rmSync(list, { force: true });
  letGo();
  const inner = folders.toReversed();
  for (const folder of inner.filter((one) => lines.includes(`folder ${one}`))) {
    takeEmpty(folder, folder === program);
  }
  return inner.filter((folder) => namesIn(folder)?.length === 0);
};
