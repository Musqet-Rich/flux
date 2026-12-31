import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { makeManifest } from '../../apps/fluxd/src/release/make-manifest.ts';
import { rcFormat } from '../../packages/protocol/src/rc-format.ts';
import { BuildError } from '../build-error.ts';
import type { TaggedCommit } from './check-tag.ts';

export interface BuiltRelease {
  // The bytes of each file, by name.
  readonly files: ReadonlyMap<string, Uint8Array>;
  readonly manifest: Uint8Array;
}

// `>=24.11` as the manifest says it: the lowest version, in full.
const lowestNode = (folder: string): string => {
  const found = /"node": ">=(\d+\.\d+)"/u.exec(readFileSync(join(folder, 'package.json'), 'utf8'));
  if (found === null) throw new BuildError('package.json does not say the lowest Node as >=24.11.');
  return `${found[1]}.0`;
};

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
