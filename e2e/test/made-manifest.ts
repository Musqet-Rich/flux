import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { makeManifest } from '../../apps/fluxd/src/release/make-manifest.ts';

// The bytes of the manifest that a release of these files would have. `text` is a program instead of the one
// in the folder.
export const madeManifest = (
  folder: string,
  version: string,
  text?: string,
): { readonly manifest: Uint8Array; readonly files: ReadonlyMap<string, Uint8Array> } => {
  const files = new Map(
    readdirSync(folder).map((name): [string, Uint8Array] => [
      name,
      name === 'fluxd.mjs' && text !== undefined
        ? new TextEncoder().encode(text)
        : readFileSync(join(folder, name)),
    ]),
  );
  const manifest = makeManifest({
    version,
    commit: '0123456789abcdef'.repeat(2) + '01234567',
    date: '2027-01-31T12:00:00Z',
    rcFormat: 1,
    node: '24.11.0',
    files,
  });
  return { manifest, files };
};
