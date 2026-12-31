import { join } from 'node:path';

import { BuildError } from './build-error.ts';
import { readManifest } from './read-manifest.ts';

// The version is that of the package.json at the root. Only `pnpm run build:release` sets the variable, so
// whatever is built in another way is a development build and says so.
export const buildOf = (
  env: NodeJS.ProcessEnv,
  version: string = readManifest(join(import.meta.dirname, '..')).version,
): { version: string; commit: string | null } => {
  const commit = env['FLUX3_RELEASE_COMMIT'] ?? '';
  if (commit === '') {
    const [numbers] = version.split('-');
    return { version: `${numbers}-dev`, commit: null };
  }
  if (!/^[0-9a-f]{40}$/u.test(commit)) {
    throw new BuildError('FLUX3_RELEASE_COMMIT is not the full id of a commit.');
  }
  return { version, commit };
};
