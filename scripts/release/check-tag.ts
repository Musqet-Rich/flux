import { releaseVersion } from '../../apps/fluxd/src/release/release-version.ts';
import { BuildError } from '../build-error.ts';
import { gitIn } from '../git-in.ts';
import { readManifest } from '../read-manifest.ts';
import { versionNotes } from './version-notes.ts';

// What the manifest of a release says of its commit. The date is that of the commit, so whoever
// makes the manifest anew gets the same bytes.
export interface TaggedCommit {
  readonly version: string;
  readonly commit: string;
  readonly date: string;
}

// Whether a candidate may be made in this checkout for this tag: the tag, the version in its
// package.json and the commit belong together, the commit is on v3, and the version has notes of its
// own. The workflow asks this before there is a draft.
export const checkTag = (folder: string, tag: string): TaggedCommit => {
  const { version } = readManifest(folder);
  if (releaseVersion.read(version)?.candidate === undefined) {
    throw new BuildError(`The version ${version} in package.json is not that of a candidate.`);
  }
  if (tag !== `v${version}`) {
    throw new BuildError(`The tag is ${tag}, but package.json says ${version}.`);
  }
  const ask = (...args: readonly string[]): string => gitIn(folder, ...args).trim();
  const commit = ask('rev-parse', 'HEAD');
  if (!ask('tag', '--points-at', 'HEAD').split('\n').includes(tag)) {
    throw new BuildError(`The tag ${tag} is not at ${commit}, which is checked out.`);
  }
  if (ask('merge-base', 'HEAD', 'origin/v3') !== commit) {
    throw new BuildError(`The commit ${commit} is not on v3.`);
  }
  versionNotes(folder, version);
  const seconds = Number(ask('show', '--no-patch', '--format=%ct', 'HEAD'));
  return { version, commit, date: new Date(seconds * 1000).toISOString().replace('.000Z', 'Z') };
};
