import { lstatSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { whatStays } from '../aside/what-stays.ts';
import { isFileOf } from '../release/is-file-of.ts';
import { readManifest, type ReleaseManifest } from '../release/read-manifest.ts';
import { releaseLimits } from '../release/release-limits.ts';
import { discardFolder } from '../update/discard-folder.ts';

const signed = new Set(['manifest.json', 'manifest.json.sig']);

const bytesOf = (path: string, most: number): Buffer | undefined => {
  const found = lstatSync(path, { throwIfNoEntry: false });
  return found?.isFile() === true && found.size <= most ? readFileSync(path) : undefined;
};

const isOurs = (folder: string, name: string, manifest: ReleaseManifest): boolean => {
  const bytes = bytesOf(join(folder, name), releaseLimits.file);
  return bytes !== undefined && (signed.has(name) || isFileOf(manifest, name, bytes));
};

// Takes the folder of a version away, and gives the paths of what stays: whatever is not as its manifest says.
// Its signature is not asked for, as nothing of it is run.
export const takeVersion = (versions: string, name: string): string[] => {
  const folder = join(versions, name);
  if (!lstatSync(folder).isDirectory()) return [folder];
  const bytes = bytesOf(join(folder, 'manifest.json'), releaseLimits.manifest);
  const manifest = bytes && readManifest(bytes);
  if (manifest?.version !== name) return [folder];
  const { ours = [], others = [] } = Object.groupBy(
    readdirSync(folder).filter((one) => !whatStays.isOfTheSystem(one)),
    (one) => (isOurs(folder, one, manifest) ? 'ours' : 'others'),
  );
  if (others.length === 0) discardFolder(versions, name);
  else for (const one of ours) rmSync(join(folder, one));
  return others.map((one) => join(folder, one));
};
