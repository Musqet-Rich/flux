import { existsSync, lstatSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { BuildError } from '../build-error.ts';
import { gitIn } from '../git-in.ts';

const placesOf = (root: string): string[] => [
  join(root, 'node_modules'),
  ...['apps', 'packages'].flatMap((folder) =>
    readdirSync(join(root, folder)).map((name) => join(root, folder, name, 'node_modules')),
  ),
];

// Sees to it that no packages are here before the signer installs its own. In a clone that it has
// not used yet any that are there stop it, as they are somebody's. In one that it has used they are
// deleted: what ran since then could have changed them, and an install would leave them so. It
// notes its use in the folder of git, before the install, so one that was cut off counts too.
export const freshPackages = (root: string): void => {
  const used = join(gitIn(root, 'rev-parse', '--absolute-git-dir').trim(), 'flux3-signing');
  const there = placesOf(root).filter(
    (place) => lstatSync(place, { throwIfNoEntry: false }) !== undefined,
  );
  if (there.length > 0 && !existsSync(used)) {
    throw new BuildError(
      `There are packages here that this command did not install: ${there.join(', ')}. ` +
        'Make a new clone.',
    );
  }
  writeFileSync(used, '');
  for (const place of there) rmSync(place, { recursive: true });
};
