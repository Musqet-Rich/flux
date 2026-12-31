import { createHash } from 'node:crypto';

import type { ReleaseManifest } from './read-manifest.ts';

// Whether these are the bytes of the file that a verified manifest calls `name`. A file that it does
// not name is none of the release.
export const isFileOf = (manifest: ReleaseManifest, name: string, bytes: Uint8Array): boolean => {
  const file = manifest.files.find((one) => one.name === name);
  return (
    file !== undefined &&
    file.size === bytes.length &&
    file.sha256 === createHash('sha256').update(bytes).digest('hex')
  );
};
