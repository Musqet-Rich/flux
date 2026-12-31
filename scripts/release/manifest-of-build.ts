import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { makeManifest } from '../../apps/fluxd/src/release/make-manifest.ts';
import { rcFormat } from '../../packages/protocol/src/rc-format.ts';
import { lowestNode } from '../lowest-node.ts';
import type { TaggedCommit } from './check-tag.ts';

export interface BuiltRelease {
  // The bytes of each file, by name.
  readonly files: ReadonlyMap<string, Uint8Array>;
  readonly manifest: Uint8Array;
}

// The files of the fluxd that was built in this checkout, all that are there, and their manifest.
export const manifestOfBuild = (folder: string, tagged: TaggedCommit): BuiltRelease => {
  const dist = join(folder, 'apps/fluxd/dist');
  const files = new Map(
    readdirSync(dist).map((name): [string, Uint8Array] => [name, readFileSync(join(dist, name))]),
  );
  return {
    files,
    manifest: makeManifest({ ...tagged, rcFormat, node: lowestNode(folder), files }),
  };
};
