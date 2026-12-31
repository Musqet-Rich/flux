import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { BuildError } from '../build-error.ts';
import { hashesOf } from '../hashes-of.ts';
import { buildTagged } from './build-tagged.ts';

// `node scripts/release/prepare-release.ts <tag> <folder>`: checks the tag, makes the release build
// and puts fluxd's files and the unsigned manifest into this new folder. It publishes nothing.

const root = join(import.meta.dirname, '../..');

const prepare = (tag: string, folder: string): void => {
  const { files, manifest } = buildTagged(root, tag);
  mkdirSync(folder);
  for (const [name, bytes] of [...files, ['manifest.json', manifest] as const]) {
    writeFileSync(join(folder, name), bytes);
  }
  console.log(`\nThe files of ${tag}:\n${hashesOf(folder, ['.'])}`);
};

const [tag, folder, ...more] = process.argv.slice(2);
try {
  if (tag === undefined || folder === undefined || more.length > 0) {
    throw new BuildError('Say the tag and a new folder for the files.');
  }
  prepare(tag, folder);
} catch (error) {
  if (!(error instanceof BuildError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
