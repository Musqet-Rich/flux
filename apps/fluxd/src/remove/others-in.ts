import { readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

import { whatStays } from '../aside/what-stays.ts';
import type { Places } from '../install/places-in.ts';
import { lockPattern } from '../update/lock-pattern.ts';
import { halfWritten } from './half-written.ts';

// What else is in the folder of the program. The list and the locks go last (`take-folders.ts`), and the data
// is told of by itself, wherever somebody has it.
export const othersIn = (places: Places, data: string): string[] => {
  const { program, versions, starter, inForce, list } = places;
  const real = realpathSync.native(program);
  if (real === data) return [];
  const known = new Set([versions, starter, inForce, list, ...halfWritten(places)]);
  return readdirSync(program)
    .filter((name) => !whatStays.isOfTheSystem(name) && !lockPattern.test(name))
    .filter((name) => !known.has(join(program, name)) && join(real, name) !== data)
    .map((name) => join(program, name));
};
