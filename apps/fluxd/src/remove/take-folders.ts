import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { whatStays } from '../aside/what-stays.ts';
import type { Places } from '../install/places-in.ts';
import { lockPattern } from '../update/lock-pattern.ts';
import { takeEmpty } from './take-empty.ts';

// Takes away the folders of the list that are empty by now, the inner ones first. `letGo` is called when
// nothing but the lock is left in the folder of the program. Gives the empty ones that are not in the list:
// an installation that was cut off before it had one may have made them, or the person.
export const takeFolders = (
  places: Places,
  lines: readonly string[],
  letGo: () => void,
): string[] => {
  const { program, versions, list, folders } = places;
  takeEmpty.take(versions, true);
  // As long as something is in there, the list says for the next installation whose it is.
  const isLast = readdirSync(program).every(
    (name) =>
      join(program, name) === list || lockPattern.test(name) || whatStays.isOfTheSystem(name),
  );
  if (isLast) rmSync(list, { force: true });
  letGo();
  const inner = folders.toReversed();
  for (const folder of inner.filter((one) => lines.includes(`folder ${one}`))) {
    takeEmpty.take(folder, folder === program);
  }
  return inner.filter((folder) => takeEmpty.namesIn(folder)?.length === 0);
};
