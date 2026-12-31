import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { verifyRelease } from '../release/verify-release.ts';
import { isPlaced } from '../update/is-placed.ts';

// Whether all of this version is there as it was signed, by its own manifest.
export const isWhole = (folder: string, version: string, keys: readonly string[]): boolean => {
  try {
    const [manifest, signature] = ['manifest.json', 'manifest.json.sig'].map((name) =>
      readFileSync(join(folder, name)),
    );
    if (manifest === undefined || signature === undefined) return false;
    const signed = { manifest, signature };
    const verified = verifyRelease({ ...signed, version, keys });
    return verified.ok && isPlaced(folder, { manifest: verified.manifest, signed }, keys);
  } catch {
    return false;
  }
};
