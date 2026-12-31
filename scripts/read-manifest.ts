import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BuildError } from './build-error.ts';

const textIn = (from: unknown, key: string): string | undefined => {
  const value: unknown =
    typeof from === 'object' && from !== null ? Reflect.get(from, key) : undefined;
  return typeof value === 'string' ? value : undefined;
};

// What the package.json of a folder says it is.
export const readManifest = (folder: string): { name: string; version: string } => {
  const file = join(folder, 'package.json');
  const manifest: unknown = JSON.parse(readFileSync(file, 'utf8'));
  const [name, version] = [textIn(manifest, 'name'), textIn(manifest, 'version')];
  if (name === undefined || version === undefined) {
    throw new BuildError(`${file} has no name or no version.`);
  }
  return { name, version };
};
