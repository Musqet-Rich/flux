import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';

import { BuildError } from '../build-error.ts';
import { checkTag, type TaggedCommit } from './check-tag.ts';
import { type BuiltRelease, manifestOfBuild } from './manifest-of-build.ts';

export interface TaggedBuild extends BuiltRelease {
  readonly tagged: TaggedCommit;
}

// Checks the tag, makes the release build of what is checked out in this folder, and writes the
// manifest. Whoever does this with the same commit gets the same bytes.
export const buildTagged = (root: string, tag: string): TaggedBuild => {
  const tagged = checkTag(root, tag);
  const { status } = spawnSync(process.execPath, [join(root, 'scripts/build-release.ts')], {
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  if (status !== 0) throw new BuildError('There is no build, so there is no release.');
  const fluxd = join(root, 'apps/fluxd/dist/fluxd.mjs');
  const said = execFileSync(process.execPath, [fluxd, '--version'], { encoding: 'utf8' });
  if (said !== `fluxd ${tagged.version}, commit ${tagged.commit}\n`) {
    throw new BuildError(`The built fluxd says it is another one: ${said}`);
  }
  return { tagged, ...manifestOfBuild(root, tagged) };
};
