import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { BuildError } from '../build-error.ts';
import { hashesOf } from '../hashes-of.ts';
import { checkTag } from './check-tag.ts';
import { manifestOfBuild } from './manifest-of-build.ts';

// `node scripts/release/prepare-release.ts <tag> <folder>`: checks the tag, makes the release build
// and puts fluxd's files and the unsigned manifest into this new folder. It publishes nothing.

const root = join(import.meta.dirname, '../..');

const prepare = (tag: string, folder: string): void => {
  const tagged = checkTag(root, tag);
  const { status } = spawnSync(process.execPath, [join(root, 'scripts/build-release.ts')], {
    stdio: 'inherit',
  });
  if (status !== 0) throw new BuildError('There is no build, so there is no release.');
  const said = execFileSync(process.execPath, [
    join(root, 'apps/fluxd/dist/fluxd.mjs'),
    '--version',
  ]);
  if (said.toString() !== `fluxd ${tagged.version}, commit ${tagged.commit}\n`) {
    throw new BuildError(`The built fluxd says it is another one: ${said.toString()}`);
  }
  const { files, manifest } = manifestOfBuild(root, tagged);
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
