import { isFileOf } from '../../apps/fluxd/src/release/is-file-of.ts';
import { readManifest } from '../../apps/fluxd/src/release/read-manifest.ts';
import { releaseFiles } from '../../apps/fluxd/src/release/release-files.ts';
import { BuildError } from '../build-error.ts';
import type { TaggedBuild } from './build-tagged.ts';

// What a box will hold the release against, so nothing is signed that a box would refuse.
export const checkBuild = (
  { tagged, files, manifest }: TaggedBuild,
  options: { readonly tag: string; readonly commit: string },
): void => {
  if (tagged.commit !== options.commit) {
    throw new BuildError(`What is checked out is ${tagged.commit}, not ${options.commit}.`);
  }
  const read = readManifest(manifest);
  if (
    read === undefined ||
    read.commit !== options.commit ||
    `v${read.version}` !== options.tag ||
    read.files.length !== files.size
  ) {
    const names = [...files.keys()].join(', ');
    throw new BuildError(`The manifest is not that of ${options.tag} with ${names}.`);
  }
  for (const [name, bytes] of files) {
    if (!releaseFiles.isName(name) || !isFileOf(read, name, bytes)) {
      throw new BuildError(`The manifest does not fit ${name}.`);
    }
  }
};
