import { join } from 'node:path';

import { BuildError } from './build-error.ts';
import { readManifest } from './read-manifest.ts';

// What each build of fluxd, the relay and the app puts in the place of `FLUX_BUILD`, which
// `buildStamp` in the protocol package reads. The version is that of the package.json at the root.
// Only `pnpm run build:release` sets the variable, so whatever is built in another way is a
// development build and says so.
export const stampBuild = (
  env: NodeJS.ProcessEnv,
  version: string = readManifest(join(import.meta.dirname, '..')).version,
): { FLUX_BUILD: string } => {
  const commit = env['FLUX3_RELEASE_COMMIT'] ?? '';
  if (commit === '') {
    const [numbers] = version.split('-');
    return { FLUX_BUILD: JSON.stringify({ version: `${numbers}-dev`, commit: null }) };
  }
  if (!/^[0-9a-f]{40}$/u.test(commit)) {
    throw new BuildError('FLUX3_RELEASE_COMMIT is not the full id of a commit.');
  }
  return { FLUX_BUILD: JSON.stringify({ version, commit }) };
};
