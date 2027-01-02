import { readdirSync } from 'node:fs';

import { releaseVersion } from '../release/release-version.ts';
import type { InForce } from '../service/in-force.ts';
import { isThere } from './is-there.ts';
import type { Places } from './places-in.ts';

const versionsIn = (folder: string): string =>
  isThere(folder)
    ? readdirSync(folder)
        .flatMap((name) => {
          const version = releaseVersion.read(name);
          return version === undefined ? [] : [{ name, version }];
        })
        .toSorted((a, b) => releaseVersion.compare(a.version, b.version))
        .map(({ name }) => name)
        .join(', ')
    : '';

// What to say ahead of a mend if nothing holds an older version back, as nobody can say what this box had.
// The names of the folders refuse nothing: one can be of an update that never came into force.
export const mayBeOlder = (
  { versions }: Places,
  version: string,
  had: InForce | undefined,
): string | undefined => {
  if (had?.current !== undefined || had?.highest !== undefined) return undefined;
  const names = versionsIn(versions);
  return `Nothing says which fluxd was in force here, so ${version} may be older than what this box had.${names === '' ? '' : ` Its versions: ${names}`}`;
};
