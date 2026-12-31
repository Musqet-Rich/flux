import { createHash } from 'node:crypto';

import { readManifest, type ReleaseManifest } from './read-manifest.ts';
import { ReleaseError } from './release-error.ts';
import { releaseFiles } from './release-files.ts';

export interface ReleaseToMake extends Pick<
  ReleaseManifest,
  'version' | 'commit' | 'date' | 'rcFormat' | 'node'
> {
  // The bytes of each file, by name.
  readonly files: ReadonlyMap<string, Uint8Array>;
}

// The bytes of the manifest, the same for the same release wherever it is made: whoever signs builds
// it anew and compares. It is made only of exactly the files a release has, and only if a box would
// take it.
export const makeManifest = ({ files, ...about }: ReleaseToMake): Uint8Array => {
  const names = [...files.keys()].toSorted();
  if (names.join() !== releaseFiles.made.toSorted().join()) {
    throw new ReleaseError(
      `a release has ${releaseFiles.made.join(', ')}, not ${names.join(', ')}`,
    );
  }
  const manifest: ReleaseManifest = {
    product: 'fluxd',
    version: about.version,
    commit: about.commit,
    date: about.date,
    rcFormat: about.rcFormat,
    node: about.node,
    files: [...files]
      .map(([name, bytes]) => ({
        name,
        size: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      }))
      .toSorted((a, b) => (a.name < b.name ? -1 : 1)),
  };
  const bytes = new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`);
  if (readManifest(bytes) === undefined) {
    throw new ReleaseError(
      `no box would take this manifest:\n${JSON.stringify(manifest, null, 2)}`,
    );
  }
  return bytes;
};
