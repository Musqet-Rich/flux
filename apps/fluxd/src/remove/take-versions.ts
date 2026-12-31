import { lstatSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { isThere } from '../install/is-there.ts';
import { releaseVersion } from '../release/release-version.ts';
import { isLeftover } from './is-leftover.ts';
import { takeVersion } from './take-version.ts';

// Takes away the versions and what was left of one, and gives the paths of what stays.
export const takeVersions = (versions: string): string[] => {
  if (!isThere(versions)) return [];
  if (!lstatSync(versions).isDirectory()) return [versions];
  return readdirSync(versions).flatMap((name) => {
    if (releaseVersion.read(name) !== undefined) return takeVersion(versions, name);
    if (!isLeftover(versions, name)) return [join(versions, name)];
    rmSync(join(versions, name), { recursive: true, force: true });
    return [];
  });
};
