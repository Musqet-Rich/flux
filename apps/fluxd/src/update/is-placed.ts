import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { whatStays } from '../aside/what-stays.ts';
import { isFileOf } from '../release/is-file-of.ts';
import { releaseLimits } from '../release/release-limits.ts';
import { verifyRelease } from '../release/verify-release.ts';
import type { FoundRelease } from './find-release.ts';
import { isOnlyOurs } from './is-only-ours.ts';

const read = (folder: string, name: string): Uint8Array | undefined => {
  const path = join(folder, name);
  const file = lstatSync(path);
  // No link, and nothing that would take for ever.
  const isFit = file.isFile() && isOnlyOurs(file) && file.size <= releaseLimits.file;
  return isFit ? readFileSync(path) : undefined;
};

// Whether a folder has all files of this release as they were signed, and nothing else but what a file
// manager leaves, and nobody else can change them. Everything is read from the disk and checked anew, the
// signature too. A folder that cannot be read has not.
export const isPlaced = (
  folder: string,
  { manifest, signed }: FoundRelease,
  keys: readonly string[],
): boolean => {
  try {
    const names = [...manifest.files.map(({ name }) => name), 'manifest.json', 'manifest.json.sig'];
    const found = lstatSync(folder);
    if (!found.isDirectory() || !isOnlyOurs(found)) return false;
    const there = readdirSync(folder).filter((name) => !whatStays.isOfTheSystem(name));
    if (there.toSorted().join('/') !== names.toSorted().join('/')) return false;
    const [text, signature] = [read(folder, 'manifest.json'), read(folder, 'manifest.json.sig')];
    if (text === undefined || signature === undefined) return false;
    if (!Buffer.from(signed.manifest).equals(text)) return false;
    const { version } = manifest;
    const verified = verifyRelease({ manifest: text, signature, version, keys });
    if (!verified.ok) return false;
    return verified.manifest.files.every(({ name }) => {
      const bytes = read(folder, name);
      return bytes !== undefined && isFileOf(verified.manifest, name, bytes);
    });
  } catch {
    return false;
  }
};
